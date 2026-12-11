/**
 * The virtual bookshelf: rooms, the bookcases in them, their shelves (numbered from
 * the top) and the copies standing on each, left to right. The whole household
 * shares one set of rooms, and either person can arrange any copy.
 *
 * A shelved copy's `location` is kept as the shelf's label ("Living room · Tall
 * bookcase · Shelf 2"), so everything that reads places (the Where filter, search,
 * Pick by place, the export) works the same for shelves as for typed places.
 */
import { SHELF_NAME_MAX, type Room, type ShelvedBook, type ShelvesResponse } from '../../shared/api'
import type { Env } from '../env'
import type { SessionUser } from '../db/users'
import { cleanLocation } from '../db/library'
import { effective, PAGES_SQL, YEAR_SQL } from '../db/editions'
import { HttpError, badRequest, notFound } from '../lib/http'
import { newId } from '../lib/ids'

/** The most copies one shelf takes in a single arrangement. */
export const MAX_SHELF_BOOKS = 400
/** The most shelves a bookcase can have. */
export const MAX_SHELVES = 20

/** A shelf's label from its row (s), bookcase (b) and room (r). */
const LABEL_SQL = `r.name || ' · ' || b.name || ' · Shelf ' || s.position`

/** Tidies a room or bookcase name: single spaces, at most 30 characters. */
export function cleanName(value: unknown, field: string): string {
  if (typeof value !== 'string') throw badRequest(`${field} must be text.`)
  const name = value.replace(/\s+/g, ' ').trim().slice(0, SHELF_NAME_MAX).trim()
  if (!name) throw badRequest(`${field} is required.`)
  return name
}

const taken = (message: string) => new HttpError(409, 'conflict', message)

// ─── Reading ─────────────────────────────────────────────────────────────────────

export async function listShelves(env: Env, user: SessionUser): Promise<ShelvesResponse> {
  const db = env.DB
  const [rooms, bookcases, shelves, books, places, unshelved] = await db.batch<Record<string, unknown>>([
    db.prepare('SELECT id, name FROM rooms WHERE household_id = ? ORDER BY position, created_at').bind(user.householdId),
    db.prepare('SELECT id, room_id, name FROM bookcases WHERE household_id = ? ORDER BY position, created_at').bind(user.householdId),
    db
      .prepare(
        `SELECT s.id, s.bookcase_id, s.position, ${LABEL_SQL} AS label
         FROM shelves s JOIN bookcases b ON b.id = s.bookcase_id JOIN rooms r ON r.id = b.room_id
         WHERE s.household_id = ? ORDER BY s.position`,
      )
      .bind(user.householdId),
    db
      .prepare(
        `SELECT li.id AS copy_id, li.shelf_id, li.edition_id, li.added_at, li.owner_user_id, li.location,
           (li.special_tags IS NOT NULL OR li.special_note IS NOT NULL) AS special,
           (SELECT l.borrower FROM loans l WHERE l.copy_id = li.id AND l.returned_at IS NULL) AS lent_to,
           ${effective('title')} AS title, ${effective('authors_text')} AS authors, ${effective('cover_url')} AS cover_url,
           e.isbn_13, ${PAGES_SQL} AS page_count, ${effective('series_name')} AS series, ${effective('series_number')} AS series_number,
           ${YEAR_SQL} AS year, rs.rating AS my_rating,
           (SELECT json_group_array(json_object('userId', r.user_id, 'status', r.status))
              FROM reading_states r JOIN users u ON u.id = r.user_id
              WHERE r.edition_id = li.edition_id AND u.household_id = ?1) AS readers,
           EXISTS (SELECT 1 FROM up_next_entries un WHERE un.user_id = ?2 AND un.edition_id = li.edition_id) AS in_up_next
         FROM library_items li
         JOIN editions e ON e.id = li.edition_id
         LEFT JOIN household_edition_overrides o ON o.household_id = ?1 AND o.edition_id = li.edition_id
         LEFT JOIN reading_states rs ON rs.user_id = ?2 AND rs.edition_id = li.edition_id
         WHERE li.household_id = ?1 AND li.shelf_id IS NOT NULL
         ORDER BY li.shelf_position, li.added_at`,
      )
      .bind(user.householdId, user.id),
    db
      .prepare(
        `SELECT MIN(location) AS name, COUNT(*) AS count FROM library_items
         WHERE household_id = ? AND location IS NOT NULL AND shelf_id IS NULL
         GROUP BY location COLLATE NOCASE ORDER BY count DESC, name COLLATE NOCASE`,
      )
      .bind(user.householdId),
    db.prepare('SELECT COUNT(*) AS n FROM library_items WHERE household_id = ? AND shelf_id IS NULL').bind(user.householdId),
  ])

  const onShelf = new Map<string, ShelvedBook[]>()
  for (const r of books!.results) {
    const book: ShelvedBook = {
      copyId: r.copy_id as string,
      editionId: r.edition_id as string,
      title: r.title as string,
      authors: (r.authors as string | null) ?? null,
      coverUrl: (r.cover_url as string | null) ?? null,
      isbn13: (r.isbn_13 as string | null) ?? null,
      addedAt: r.added_at as number,
      copies: [
        {
          id: r.copy_id as string,
          ownerUserId: (r.owner_user_id as string | null) ?? null,
          location: (r.location as string | null) ?? null,
          lentTo: (r.lent_to as string | null) ?? null,
          special: r.special === 1,
        },
      ],
      pageCount: (r.page_count as number | null) ?? null,
      series: (r.series as string | null) ?? null,
      seriesNumber: (r.series as string | null) ? ((r.series_number as string | null) ?? null) : null,
      year: (r.year as number | null) ?? null,
      myRating: (r.my_rating as number | null) ?? null,
      readers: JSON.parse(r.readers as string),
      inMyUpNext: r.in_up_next === 1,
    }
    const list = onShelf.get(r.shelf_id as string) ?? []
    list.push(book)
    onShelf.set(r.shelf_id as string, list)
  }

  const out: Room[] = rooms!.results.map((r) => ({ id: r.id as string, name: r.name as string, bookcases: [] }))
  const roomById = new Map(out.map((r) => [r.id, r]))
  const caseById = new Map<string, Room['bookcases'][number]>()
  for (const b of bookcases!.results) {
    const bookcase = { id: b.id as string, roomId: b.room_id as string, name: b.name as string, shelves: [] }
    caseById.set(bookcase.id, bookcase)
    roomById.get(bookcase.roomId)?.bookcases.push(bookcase)
  }
  for (const s of shelves!.results) {
    caseById.get(s.bookcase_id as string)?.shelves.push({
      id: s.id as string,
      number: s.position as number,
      label: s.label as string,
      books: onShelf.get(s.id as string) ?? [],
    })
  }
  return {
    rooms: out,
    places: places!.results.map((p) => ({ name: p.name as string, count: p.count as number })),
    unshelved: (unshelved!.results[0]?.n as number) ?? 0,
  }
}

// ─── Rooms and bookcases ─────────────────────────────────────────────────────────

async function requireRoom(env: Env, user: SessionUser, roomId: string) {
  const room = await env.DB.prepare('SELECT id, name FROM rooms WHERE id = ? AND household_id = ?').bind(roomId, user.householdId).first<{ id: string; name: string }>()
  if (!room) throw notFound('That room isn’t in your house.')
  return room
}

async function requireBookcase(env: Env, user: SessionUser, bookcaseId: string) {
  const bookcase = await env.DB.prepare('SELECT id, room_id, name FROM bookcases WHERE id = ? AND household_id = ?')
    .bind(bookcaseId, user.householdId)
    .first<{ id: string; room_id: string; name: string }>()
  if (!bookcase) throw notFound('That bookcase isn’t in your house.')
  return bookcase
}

export async function requireShelf(env: Env, user: SessionUser, shelfId: string) {
  const shelf = await env.DB.prepare('SELECT id, bookcase_id, position FROM shelves WHERE id = ? AND household_id = ?')
    .bind(shelfId, user.householdId)
    .first<{ id: string; bookcase_id: string; position: number }>()
  if (!shelf) throw notFound('That shelf isn’t in your house.')
  return shelf
}

async function roomNamed(env: Env, user: SessionUser, name: string) {
  return env.DB.prepare('SELECT id FROM rooms WHERE household_id = ? AND name = ? COLLATE NOCASE').bind(user.householdId, name).first<{ id: string }>()
}

async function bookcaseNamed(env: Env, roomId: string, name: string) {
  return env.DB.prepare('SELECT id FROM bookcases WHERE room_id = ? AND name = ? COLLATE NOCASE').bind(roomId, name).first<{ id: string }>()
}

/** Writes every shelved copy's place from its shelf's current label. */
function relabel(env: Env, user: SessionUser) {
  return env.DB.prepare(
    `UPDATE library_items SET location = (
       SELECT ${LABEL_SQL} FROM shelves s JOIN bookcases b ON b.id = s.bookcase_id JOIN rooms r ON r.id = b.room_id
       WHERE s.id = library_items.shelf_id), updated_at = ?
     WHERE household_id = ? AND shelf_id IS NOT NULL`,
  ).bind(Date.now(), user.householdId)
}

export async function createRoom(env: Env, user: SessionUser, nameInput: unknown): Promise<string> {
  const name = cleanName(nameInput, 'Room name')
  if (await roomNamed(env, user, name)) throw taken(`You already have a room called ${name}.`)
  const id = newId()
  await env.DB.prepare(
    `INSERT INTO rooms (id, household_id, name, position, created_at)
     VALUES (?1, ?2, ?3, (SELECT COALESCE(MAX(position), 0) + 1 FROM rooms WHERE household_id = ?2), ?4)`,
  )
    .bind(id, user.householdId, name, Date.now())
    .run()
  return id
}

export async function renameRoom(env: Env, user: SessionUser, roomId: string, nameInput: unknown): Promise<void> {
  const room = await requireRoom(env, user, roomId)
  const name = cleanName(nameInput, 'Room name')
  const other = await roomNamed(env, user, name)
  if (other && other.id !== room.id) throw taken(`You already have a room called ${name}.`)
  await env.DB.batch([env.DB.prepare('UPDATE rooms SET name = ? WHERE id = ?').bind(name, room.id), relabel(env, user)])
}

/** Takes the room, its bookcases and shelves away. The books stay in the library,
 *  with no place. */
export async function deleteRoom(env: Env, user: SessionUser, roomId: string): Promise<void> {
  const room = await requireRoom(env, user, roomId)
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE library_items SET shelf_id = NULL, shelf_position = NULL, location = NULL, updated_at = ?
       WHERE shelf_id IN (SELECT s.id FROM shelves s JOIN bookcases b ON b.id = s.bookcase_id WHERE b.room_id = ?)`,
    ).bind(Date.now(), room.id),
    env.DB.prepare('DELETE FROM rooms WHERE id = ?').bind(room.id),
  ])
}

/** A new bookcase at the end of a room, with this many empty shelves. */
export async function createBookcase(env: Env, user: SessionUser, roomId: string, nameInput: unknown, shelfCount: number): Promise<string> {
  const room = await requireRoom(env, user, roomId)
  const name = cleanName(nameInput, 'Bookcase name')
  if (await bookcaseNamed(env, room.id, name)) throw taken(`${room.name} already has a bookcase called ${name}.`)
  const id = newId()
  const now = Date.now()
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO bookcases (id, room_id, household_id, name, position, created_at)
       VALUES (?1, ?2, ?3, ?4, (SELECT COALESCE(MAX(position), 0) + 1 FROM bookcases WHERE room_id = ?2), ?5)`,
    ).bind(id, room.id, user.householdId, name, now),
    ...Array.from({ length: shelfCount }, (_, i) =>
      env.DB.prepare('INSERT INTO shelves (id, bookcase_id, household_id, position, created_at) VALUES (?, ?, ?, ?, ?)').bind(newId(), id, user.householdId, i + 1, now),
    ),
  ])
  return id
}

/** Renames a bookcase or carries it to another room (its books go with it). */
export async function updateBookcase(env: Env, user: SessionUser, bookcaseId: string, change: { name?: unknown; roomId?: string }): Promise<void> {
  const bookcase = await requireBookcase(env, user, bookcaseId)
  const name = change.name === undefined ? bookcase.name : cleanName(change.name, 'Bookcase name')
  const room = change.roomId ? await requireRoom(env, user, change.roomId) : await requireRoom(env, user, bookcase.room_id)
  const other = await bookcaseNamed(env, room.id, name)
  if (other && other.id !== bookcase.id) throw taken(`${room.name} already has a bookcase called ${name}.`)
  const moving = room.id !== bookcase.room_id
  await env.DB.batch([
    moving
      ? env.DB.prepare(
          `UPDATE bookcases SET name = ?1, room_id = ?2,
             position = (SELECT COALESCE(MAX(position), 0) + 1 FROM bookcases WHERE room_id = ?2) WHERE id = ?3`,
        ).bind(name, room.id, bookcase.id)
      : env.DB.prepare('UPDATE bookcases SET name = ? WHERE id = ?').bind(name, bookcase.id),
    relabel(env, user),
  ])
}

export async function deleteBookcase(env: Env, user: SessionUser, bookcaseId: string): Promise<void> {
  const bookcase = await requireBookcase(env, user, bookcaseId)
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE library_items SET shelf_id = NULL, shelf_position = NULL, location = NULL, updated_at = ?
       WHERE shelf_id IN (SELECT id FROM shelves WHERE bookcase_id = ?)`,
    ).bind(Date.now(), bookcase.id),
    env.DB.prepare('DELETE FROM bookcases WHERE id = ?').bind(bookcase.id),
  ])
}

/** A new empty shelf at the bottom of a bookcase. */
export async function addShelf(env: Env, user: SessionUser, bookcaseId: string): Promise<string> {
  const bookcase = await requireBookcase(env, user, bookcaseId)
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM shelves WHERE bookcase_id = ?').bind(bookcase.id).first<{ n: number }>()
  if ((count?.n ?? 0) >= MAX_SHELVES) throw badRequest(`A bookcase can have up to ${MAX_SHELVES} shelves.`)
  const id = newId()
  await env.DB.prepare('INSERT INTO shelves (id, bookcase_id, household_id, position, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, bookcase.id, user.householdId, (count?.n ?? 0) + 1, Date.now())
    .run()
  return id
}

/** Takes a shelf out; its books stay in the library with no place, and the shelves
 *  below move up a number. */
export async function deleteShelf(env: Env, user: SessionUser, shelfId: string): Promise<void> {
  const shelf = await requireShelf(env, user, shelfId)
  await env.DB.batch([
    env.DB.prepare('UPDATE library_items SET shelf_id = NULL, shelf_position = NULL, location = NULL, updated_at = ? WHERE shelf_id = ?').bind(Date.now(), shelf.id),
    env.DB.prepare('DELETE FROM shelves WHERE id = ?').bind(shelf.id),
    env.DB.prepare('UPDATE shelves SET position = position - 1 WHERE bookcase_id = ? AND position > ?').bind(shelf.bookcase_id, shelf.position),
    relabel(env, user),
  ])
}

// ─── Arranging books ─────────────────────────────────────────────────────────────

async function labelOf(env: Env, shelfId: string): Promise<string> {
  const row = await env.DB.prepare(
    `SELECT ${LABEL_SQL} AS label FROM shelves s JOIN bookcases b ON b.id = s.bookcase_id JOIN rooms r ON r.id = b.room_id WHERE s.id = ?`,
  )
    .bind(shelfId)
    .first<{ label: string }>()
  return row!.label
}

/**
 * Sets everything on a shelf, left to right. Copies listed here move onto it (from
 * another shelf, a typed place or nowhere); copies that were on it and aren't
 * listed come off it, with no place. One call covers reordering, adding from the
 * library, moving and taking books off.
 */
export async function setShelfBooks(env: Env, user: SessionUser, shelfId: string, copyIds: string[]): Promise<void> {
  const shelf = await requireShelf(env, user, shelfId)
  const ids = [...new Set(copyIds)]
  if (ids.length > MAX_SHELF_BOOKS) throw badRequest(`A shelf can hold up to ${MAX_SHELF_BOOKS} books.`)
  if (ids.length) {
    const known = await env.DB.prepare(`SELECT COUNT(*) AS n FROM library_items WHERE household_id = ? AND id IN (SELECT value FROM json_each(?))`)
      .bind(user.householdId, JSON.stringify(ids))
      .first<{ n: number }>()
    if ((known?.n ?? 0) !== ids.length) throw notFound('One of those books isn’t in your library.')
  }
  const label = await labelOf(env, shelf.id)
  const now = Date.now()
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE library_items SET shelf_id = NULL, shelf_position = NULL, location = NULL, updated_at = ?
       WHERE shelf_id = ? AND id NOT IN (SELECT value FROM json_each(?))`,
    ).bind(now, shelf.id, JSON.stringify(ids)),
    env.DB.prepare(
      `UPDATE library_items SET shelf_id = ?1, location = ?2, updated_at = ?3,
         shelf_position = (SELECT j.key + 1 FROM json_each(?4) j WHERE j.value = library_items.id)
       WHERE household_id = ?5 AND id IN (SELECT value FROM json_each(?4))`,
    ).bind(shelf.id, label, now, JSON.stringify(ids), user.householdId),
  ])
}

/** Stands a copy at the right-hand end of a shelf (moving it there if it's already
 *  on it), or takes it off its shelf with shelfId null. */
export async function shelveCopy(env: Env, user: SessionUser, copyId: string, shelfId: string | null): Promise<void> {
  const copy = await env.DB.prepare('SELECT id FROM library_items WHERE id = ? AND household_id = ?').bind(copyId, user.householdId).first()
  if (!copy) throw notFound('That copy isn’t in your library.')
  if (!shelfId) {
    await env.DB.prepare('UPDATE library_items SET shelf_id = NULL, shelf_position = NULL, location = NULL, updated_at = ? WHERE id = ? AND shelf_id IS NOT NULL')
      .bind(Date.now(), copyId)
      .run()
    return
  }
  const shelf = await requireShelf(env, user, shelfId)
  await appendCopy(env, shelf.id, copyId)
}

function appendCopy(env: Env, shelfId: string, copyId: string) {
  return appendCopyStatement(env.DB, shelfId, copyId).run()
}

/** Stands a copy at the right-hand end of a shelf; in a batch, copies go on in order. */
export function appendCopyStatement(db: D1Database, shelfId: string, copyId: string) {
  return db
    .prepare(
      `UPDATE library_items SET shelf_id = ?1, updated_at = ?3,
         shelf_position = (SELECT COALESCE(MAX(shelf_position), 0) + 1 FROM library_items WHERE shelf_id = ?1 AND id <> ?2),
         location = (SELECT ${LABEL_SQL} FROM shelves s JOIN bookcases b ON b.id = s.bookcase_id JOIN rooms r ON r.id = b.room_id WHERE s.id = ?1)
       WHERE id = ?2`,
    )
    .bind(shelfId, copyId, Date.now())
}

/** The shelf whose label ("Living room · Tall case · shelf 2") is exactly this place. */
export async function shelfLabelled(env: Env, user: SessionUser, place: string): Promise<string | null> {
  const row = await env.DB.prepare(
    `SELECT s.id FROM shelves s JOIN bookcases b ON b.id = s.bookcase_id JOIN rooms r ON r.id = b.room_id
     WHERE s.household_id = ? AND ${LABEL_SQL} = ? COLLATE NOCASE`,
  )
    .bind(user.householdId, place)
    .first<{ id: string }>()
  return row?.id ?? null
}

/**
 * Scanning a shelf, left to right: the household's copy of this book goes to the
 * end of the shelf. With more than one copy, one already on this shelf is moved
 * (a rescan puts it in order), then one on no shelf, then yours, then the first.
 */
export async function appendEdition(env: Env, user: SessionUser, shelfId: string, editionId: string): Promise<{ copyId: string; label: string }> {
  const shelf = await requireShelf(env, user, shelfId)
  const copy = await env.DB.prepare(
    `SELECT id FROM library_items WHERE household_id = ? AND edition_id = ?
     ORDER BY (shelf_id IS ?) DESC, shelf_id IS NULL DESC, owner_user_id IS ? DESC, added_at LIMIT 1`,
  )
    .bind(user.householdId, editionId, shelf.id, user.id)
    .first<{ id: string }>()
  if (!copy) throw notFound('That book isn’t in your library.')
  await appendCopy(env, shelf.id, copy.id)
  return { copyId: copy.id, label: await labelOf(env, shelf.id) }
}

/** If a typed place is exactly a shelf's label, the copy goes on that shelf;
 *  otherwise it comes off any shelf it was on. */
export async function matchPlaceToShelf(env: Env, user: SessionUser, copyId: string, place: string | null): Promise<void> {
  const shelf = place
    ? await env.DB.prepare(
        `SELECT s.id FROM shelves s JOIN bookcases b ON b.id = s.bookcase_id JOIN rooms r ON r.id = b.room_id
         WHERE s.household_id = ? AND ${LABEL_SQL} = ? COLLATE NOCASE`,
      )
        .bind(user.householdId, place)
        .first<{ id: string }>()
    : null
  if (shelf) {
    const current = await env.DB.prepare('SELECT shelf_id FROM library_items WHERE id = ?').bind(copyId).first<{ shelf_id: string | null }>()
    if (current?.shelf_id !== shelf.id) await appendCopy(env, shelf.id, copyId)
  } else {
    await env.DB.prepare('UPDATE library_items SET shelf_id = NULL, shelf_position = NULL WHERE id = ?').bind(copyId).run()
  }
}

/**
 * Turns a typed place into a shelf: every copy with that place (and no shelf yet)
 * goes onto the shelf given, after what's already there. With no shelf given, the
 * place becomes a room of its own (or joins the room of that name) with a new
 * one-shelf bookcase, to rename and split up later.
 */
export async function convertPlace(env: Env, user: SessionUser, placeInput: string, shelfId: string | null): Promise<{ shelfId: string; moved: number }> {
  const place = cleanLocation(placeInput)
  if (!place) throw badRequest('Which place?')
  const { results } = await env.DB.prepare(
    'SELECT id FROM library_items WHERE household_id = ? AND location = ? COLLATE NOCASE AND shelf_id IS NULL ORDER BY added_at',
  )
    .bind(user.householdId, place)
    .all<{ id: string }>()
  if (!results.length) throw notFound('Nothing is filed there any more.')

  let target = shelfId
  if (target) {
    await requireShelf(env, user, target)
  } else {
    const roomName = cleanName(place, 'Room name')
    const roomId = (await roomNamed(env, user, roomName))?.id ?? (await createRoom(env, user, roomName))
    const existing = await env.DB.prepare('SELECT name FROM bookcases WHERE room_id = ?').bind(roomId).all<{ name: string }>()
    const names = new Set(existing.results.map((b) => b.name.toLowerCase()))
    let n = 1
    while (names.has(`bookcase ${n}`)) n++
    const bookcaseId = await createBookcase(env, user, roomId, `Bookcase ${n}`, 1)
    target = (await env.DB.prepare('SELECT id FROM shelves WHERE bookcase_id = ?').bind(bookcaseId).first<{ id: string }>())!.id
  }

  const start = await env.DB.prepare('SELECT COALESCE(MAX(shelf_position), 0) AS n FROM library_items WHERE shelf_id = ?').bind(target).first<{ n: number }>()
  const label = await labelOf(env, target)
  const now = Date.now()
  await env.DB.batch(
    results.map((r, i) =>
      env.DB.prepare('UPDATE library_items SET shelf_id = ?, shelf_position = ?, location = ?, updated_at = ? WHERE id = ?').bind(target, (start?.n ?? 0) + i + 1, label, now, r.id),
    ),
  )
  return { shelfId: target, moved: results.length }
}
