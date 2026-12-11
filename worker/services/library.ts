import { matchPlaceToShelf } from './bookshelves'
import { listNotes } from './notes'
import { archiveStatement, isReread, listPastReads } from './rereads'
import { listBorrowings } from './borrowings'
import { listBookSuggestions } from './suggestions'
import type {
  AddToLibraryResponse,
  BookDetail,
  EditableEditionFields,
  EditableField,
  OwnerChoice,
  ReadingStatus,
} from '../../shared/api'
import type { Env } from '../env'
import type { SessionUser } from '../db/users'
import { listHouseholdMembers } from '../db/users'
import { getEditionForHousehold, FIELD_COLUMNS } from '../db/editions'
import { clearSessions, listMySessions, readingPace, recordFinish, recordPageChange } from './sessions'
import { getCopy, householdPlace, householdUserIdsWith, isInHouseholdLibrary, listBookTags, listCopies, listReaders } from '../db/library'
import { badRequest, forbidden, HttpError, notFound } from '../lib/http'
import { newId } from '../lib/ids'
import { authorSortKey } from '../providers/normalise'

/** Turns "me" / "ours" / "member:<id>" into an owner id (null = Ours), checking that
 *  the member really is in the caller's household. */
export async function resolveOwner(db: D1Database, user: SessionUser, owner: OwnerChoice): Promise<string | null> {
  if (owner === 'me') return user.id
  if (owner === 'ours') return null
  const memberId = owner.slice('member:'.length)
  const members = await listHouseholdMembers(db, user.householdId)
  if (!members.some((m) => m.id === memberId)) throw new HttpError(400, 'invalid_request', 'That person isn’t in your household.')
  return memberId
}

export async function getBookDetail(env: Env, user: SessionUser, editionId: string, options: { force?: boolean } = {}): Promise<BookDetail> {
  const [view, copies, readers, upNextUserIds, wishlistUserIds, tags, mySessions, notes, authorRows, pastReads, borrowings, suggestions] = await Promise.all([
    getEditionForHousehold(env.DB, user.householdId, editionId),
    listCopies(env.DB, user.householdId, editionId),
    listReaders(env.DB, user.householdId, editionId),
    householdUserIdsWith(env.DB, 'up_next_entries', user.householdId, editionId),
    householdUserIdsWith(env.DB, 'wishlist_items', user.householdId, editionId),
    listBookTags(env.DB, user.householdId, editionId),
    listMySessions(env.DB, user.id, editionId),
    listNotes(env.DB, user.householdId, editionId),
    env.DB.prepare('SELECT a.id, a.name FROM edition_authors ea JOIN authors a ON a.id = ea.author_id WHERE ea.edition_id = ? ORDER BY ea.position')
      .bind(editionId)
      .all<{ id: string; name: string }>(),
    listPastReads(env.DB, user.id, editionId),
    listBorrowings(env.DB, user.householdId, editionId),
    listBookSuggestions(env.DB, user.id, editionId),
  ])
  // Only books the household owns, wishes for, has read or borrowed are visible: never an arbitrary edition id.
  if (!view || (!options.force && copies.length === 0 && wishlistUserIds.length === 0 && readers.length === 0 && borrowings.length === 0)) {
    throw notFound('That book isn’t in your library.')
  }
  const reading = readers.some((r) => r.userId === user.id && r.status === 'reading')
  return { ...view, copies, readers, upNextUserIds, wishlistUserIds, myPace: reading ? await readingPace(env, user) : null, tags, mySessions, notes, authorLinks: authorRows.results, pastReads, borrowings, suggestions }
}

/** Fixes when you started or finished a book, e.g. one read years ago. `undefined`
 *  leaves a date as it is; null clears it. */
export async function setReadingDates(
  env: Env,
  user: SessionUser,
  editionId: string,
  dates: { startedAt?: number | null; finishedAt?: number | null },
): Promise<BookDetail> {
  const state = await env.DB.prepare('SELECT status, started_at, finished_at FROM reading_states WHERE user_id = ? AND edition_id = ?')
    .bind(user.id, editionId)
    .first<{ status: ReadingStatus; started_at: number | null; finished_at: number | null }>()
  if (!state || state.status === 'unread') throw badRequest('Mark the book as reading or read first.')
  const startedAt = dates.startedAt === undefined ? state.started_at : dates.startedAt
  const finishedAt = dates.finishedAt === undefined ? state.finished_at : dates.finishedAt
  const ended = state.status === 'read' || state.status === 'did_not_finish'
  if (finishedAt !== null && !ended) throw badRequest('Only a book you’ve read (or stopped) has an end date.')
  if (ended && finishedAt === null) throw badRequest(state.status === 'read' ? 'A book you’ve read needs a finish date.' : 'Say when you stopped.')
  if (startedAt !== null && finishedAt !== null && startedAt > finishedAt) throw badRequest('You can’t finish a book before you start it.')
  await env.DB.prepare('UPDATE reading_states SET started_at = ?, finished_at = ?, updated_at = ? WHERE user_id = ? AND edition_id = ?')
    .bind(startedAt, finishedAt, Date.now(), user.id, editionId)
    .run()
  return getBookDetail(env, user, editionId)
}

/** Reading status and ratings are your own history, so any book Folio knows can have one. */
async function requireEdition(env: Env, editionId: string) {
  const row = await env.DB.prepare('SELECT 1 AS ok FROM editions WHERE id = ?').bind(editionId).first()
  if (!row) throw notFound('We couldn’t find that book.')
}

/** An "unread", unrated state on a book nobody in the household owns says nothing: drop it. */
async function tidyHistory(env: Env, user: SessionUser, editionId: string) {
  await env.DB.prepare(
    `DELETE FROM reading_states WHERE user_id = ?1 AND edition_id = ?2 AND status = 'unread' AND rating IS NULL
       AND NOT EXISTS (SELECT 1 FROM library_items WHERE household_id = ?3 AND edition_id = ?2)
       AND NOT EXISTS (SELECT 1 FROM past_reads WHERE user_id = ?1 AND edition_id = ?2)`,
  )
    .bind(user.id, editionId, user.householdId)
    .run()
  // The household's corrections stay while anyone still has the book in their history.
  await env.DB.prepare(
    `DELETE FROM household_edition_overrides WHERE household_id = ?1 AND edition_id = ?2
       AND NOT EXISTS (SELECT 1 FROM library_items WHERE household_id = ?1 AND edition_id = ?2)
       AND NOT EXISTS (SELECT 1 FROM reading_states r JOIN users u ON u.id = r.user_id WHERE u.household_id = ?1 AND r.edition_id = ?2)`,
  )
    .bind(user.householdId, editionId)
    .run()
}

async function requireInLibrary(env: Env, user: SessionUser, editionId: string) {
  if (!(await isInHouseholdLibrary(env.DB, user.householdId, editionId))) throw notFound('That book isn’t in your library.')
}

function isUniqueViolation(error: unknown) {
  return error instanceof Error && /UNIQUE constraint failed/i.test(error.message)
}

/**
 * Adds a copy to the household shelf. Rules:
 * - Nobody owns the same edition twice (and the household can't have two "Ours").
 * - If someone else in the household already has a copy, the caller must confirm
 *   with `allowAnotherCopy` (it's usually a duplicate scan, occasionally a real
 *   second copy).
 * - The new owner's wishlist entry (everyone's, for "Ours") is removed in the same
 *   transaction: you don't wish for books you own.
 */
export async function addToLibrary(
  env: Env,
  user: SessionUser,
  editionId: string,
  owner: OwnerChoice,
  allowAnotherCopy: boolean,
  location: string | null = null,
): Promise<AddToLibraryResponse> {
  const edition = await env.DB.prepare('SELECT id FROM editions WHERE id = ?').bind(editionId).first()
  if (!edition) throw notFound('We couldn’t find that book.')
  const ownerId = await resolveOwner(env.DB, user, owner)

  const copies = await listCopies(env.DB, user.householdId, editionId)
  const conflict = (message: string) => new HttpError(409, 'already_owned', message, { editionId, copies })
  if (copies.some((c) => c.ownerUserId === ownerId)) {
    throw conflict(ownerId === null ? 'This book is already on your shared shelf.' : ownerId === user.id ? 'You already own this book.' : 'They already own this book.')
  }
  if (copies.length > 0 && !allowAnotherCopy) throw conflict('Someone in your household already owns this book.')

  const now = Date.now()
  const copyId = newId()
  const place = await householdPlace(env.DB, user.householdId, location)
  // Buying a book fulfils wishes for this edition, and for "any edition" of the same work.
  const fulfilled = `(edition_id = ?1 OR (any_edition = 1 AND edition_id IN (
      SELECT o.id FROM editions o JOIN editions t ON t.id = ?1 WHERE t.work_id IS NOT NULL AND o.work_id = t.work_id)))`
  const removeWishlist =
    ownerId === null
      ? env.DB.prepare(`DELETE FROM wishlist_items WHERE ${fulfilled} AND user_id IN (SELECT id FROM users WHERE household_id = ?2)`).bind(editionId, user.householdId)
      : env.DB.prepare(`DELETE FROM wishlist_items WHERE ${fulfilled} AND user_id = ?2`).bind(editionId, ownerId)

  try {
    await env.DB.batch([
      env.DB.prepare(
        'INSERT INTO library_items (id, household_id, edition_id, owner_user_id, added_by_user_id, added_at, updated_at, location) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ).bind(copyId, user.householdId, editionId, ownerId, user.id, now, now, place),
      removeWishlist,
    ])
  } catch (error) {
    if (isUniqueViolation(error)) throw conflict('This book is already in your library.')
    throw error
  }
  if (place) await matchPlaceToShelf(env, user, copyId, place)

  const book = await getBookDetail(env, user, editionId)
  return { copy: book.copies.find((c) => c.id === copyId)!, book }
}

/** You can change or remove your own copies and shared ("Ours") ones, but not a
 *  copy that belongs to someone else. */
async function requireEditableCopy(env: Env, user: SessionUser, copyId: string) {
  const copy = await getCopy(env.DB, user.householdId, copyId)
  if (!copy) throw notFound('That book isn’t in your library.')
  if (copy.owner_user_id !== null && copy.owner_user_id !== user.id) throw forbidden('Only its owner can change this copy.')
  return copy
}

export async function removeCopy(env: Env, user: SessionUser, copyId: string): Promise<void> {
  await requireEditableCopy(env, user, copyId)
  // Triggers tidy Up Next, reading states and corrections if this was the last copy.
  await env.DB.prepare('DELETE FROM library_items WHERE id = ? AND household_id = ?').bind(copyId, user.householdId).run()
}

export async function changeCopyOwner(env: Env, user: SessionUser, copyId: string, owner: OwnerChoice): Promise<BookDetail> {
  const copy = await requireEditableCopy(env, user, copyId)
  const ownerId = await resolveOwner(env.DB, user, owner)
  if (ownerId !== copy.owner_user_id) {
    try {
      await env.DB.prepare('UPDATE library_items SET owner_user_id = ?, updated_at = ? WHERE id = ?').bind(ownerId, Date.now(), copyId).run()
    } catch (error) {
      if (isUniqueViolation(error)) throw new HttpError(409, 'already_owned', 'They already have their own copy of this book.')
      throw error
    }
  }
  return getBookDetail(env, user, copy.edition_id)
}

/** Sets (1–5) or clears (null) your star rating. Kept if your status changes later. */
export async function setRating(env: Env, user: SessionUser, editionId: string, rating: number | null): Promise<BookDetail> {
  await requireEdition(env, editionId)
  const now = Date.now()
  await env.DB.prepare(
    `INSERT INTO reading_states (user_id, edition_id, status, rating, updated_at) VALUES (?1, ?2, 'unread', ?3, ?4)
     ON CONFLICT (user_id, edition_id) DO UPDATE SET rating = excluded.rating, updated_at = excluded.updated_at`,
  )
    .bind(user.id, editionId, rating, now)
    .run()
  await tidyHistory(env, user, editionId)
  return getBookDetail(env, user, editionId, { force: true })
}

/** The state a page or status change starts from, for recording reading sessions. */
async function currentState(env: Env, user: SessionUser, editionId: string) {
  return env.DB.prepare('SELECT status, progress_page, started_at, finished_at, rating FROM reading_states WHERE user_id = ? AND edition_id = ?')
    .bind(user.id, editionId)
    .first<{ status: ReadingStatus; progress_page: number | null; started_at: number | null; finished_at: number | null; rating: number | null }>()
}

/**
 * The page you're on. Setting one on a book you haven't started marks it as
 * reading. With `today` (the phone's date), moving forward is recorded as today's
 * reading session.
 */
export async function setProgress(env: Env, user: SessionUser, editionId: string, page: number | null, today: string | null = null): Promise<BookDetail> {
  await requireEdition(env, editionId)
  const before = await currentState(env, user, editionId)
  const now = Date.now()
  await env.DB.prepare(
    `INSERT INTO reading_states (user_id, edition_id, status, started_at, progress_page, updated_at) VALUES (?1, ?2, 'reading', ?4, ?3, ?4)
     ON CONFLICT (user_id, edition_id) DO UPDATE SET
       progress_page = ?3,
       started_at = CASE WHEN reading_states.status = 'unread' AND ?3 IS NOT NULL THEN ?4 ELSE reading_states.started_at END,
       -- Moving your page on a paused book means you're reading it again.
       status = CASE WHEN reading_states.status IN ('unread', 'paused') AND ?3 IS NOT NULL THEN 'reading' ELSE reading_states.status END,
       updated_at = ?4`,
  )
    .bind(user.id, editionId, page, now)
    .run()
  if (page !== null && today && before?.status !== 'read' && before?.status !== 'did_not_finish') {
    const startedNow = !before || before.status === 'unread'
    await recordPageChange(env, user, editionId, { before: before?.progress_page ?? null, page, startedNow, today })
  }
  await tidyHistory(env, user, editionId)
  return getBookDetail(env, user, editionId, { force: true })
}

/**
 * Sets your reading status, recording start and finish dates as it changes. Marking
 * a book read takes it off your Up Next (database trigger) and, with `today`, ends
 * today's session at the last page if you were tracking pages. Setting it back to
 * unread forgets its dates and sessions.
 */
export async function setReadingStatus(env: Env, user: SessionUser, editionId: string, status: ReadingStatus, today: string | null = null): Promise<BookDetail> {
  await requireEdition(env, editionId)
  const before = await currentState(env, user, editionId)
  if (status === 'read' && today && before?.status === 'reading') await recordFinish(env, user, editionId, before.progress_page, today)
  const now = Date.now()
  // Reading a finished book again keeps the earlier read (see rereads.ts).
  if (before && isReread(before, status, now)) await archiveStatement(env.DB, user.id, editionId, before).run()
  await env.DB.prepare(
    `INSERT INTO reading_states (user_id, edition_id, status, started_at, finished_at, updated_at)
     VALUES (?1, ?2, ?3, CASE WHEN ?3 IN ('reading', 'paused', 'did_not_finish') THEN ?4 END, CASE WHEN ?3 IN ('read', 'did_not_finish') THEN ?4 END, ?4)
     ON CONFLICT (user_id, edition_id) DO UPDATE SET
       -- Starting afresh sets the start date; picking a paused or abandoned book back up keeps it.
       started_at = CASE
         WHEN excluded.status = 'unread' THEN NULL
         WHEN excluded.status = 'reading' AND reading_states.status NOT IN ('reading', 'paused', 'did_not_finish') THEN ?4
         WHEN excluded.status IN ('paused', 'did_not_finish') THEN COALESCE(reading_states.started_at, ?4)
         ELSE reading_states.started_at END,
       -- Read: when you finished. Did not finish: when you stopped.
       finished_at = CASE
         WHEN excluded.status IN ('read', 'did_not_finish') AND reading_states.status != excluded.status THEN ?4
         WHEN excluded.status IN ('read', 'did_not_finish') THEN reading_states.finished_at
         ELSE NULL END,
       progress_page = CASE WHEN excluded.status IN ('reading', 'paused', 'did_not_finish') THEN reading_states.progress_page END,
       status = excluded.status,
       updated_at = ?4`,
  )
    .bind(user.id, editionId, status, now)
    .run()
  if (status === 'unread') await clearSessions(env, user, editionId)
  await tidyHistory(env, user, editionId)
  return getBookDetail(env, user, editionId, { force: true })
}

/**
 * Saves household corrections to a book's details. A value equal to the shared
 * record removes the correction; clearing a field the record has stores the
 * "cleared" marker. The shared `editions` row is never modified.
 */
export async function updateBookDetails(
  env: Env,
  user: SessionUser,
  editionId: string,
  changes: Partial<EditableEditionFields>,
): Promise<BookDetail> {
  await requireInLibrary(env, user, editionId)
  const current = await getEditionForHousehold(env.DB, user.householdId, editionId)
  if (!current) throw notFound()

  const existing = await env.DB.prepare('SELECT * FROM household_edition_overrides WHERE household_id = ? AND edition_id = ?')
    .bind(user.householdId, editionId)
    .first<Record<string, string | number | null>>()

  const next: Record<string, string | number | null> = {}
  for (const [field, { column }] of Object.entries(FIELD_COLUMNS) as [EditableField, { column: string }][]) {
    const stored = existing?.[column] ?? null
    if (!(field in changes)) {
      next[column] = stored
      continue
    }
    const value = changes[field] ?? null
    const original = current.original[field]
    if (value === original) next[column] = null
    else if (value === null) next[column] = field === 'pageCount' ? 0 : ''
    else next[column] = value
  }
  const effectiveAuthors = next.authors_text === null ? current.original.authors : next.authors_text === '' ? null : (next.authors_text as string)
  next.author_sort = next.authors_text === null ? null : (authorSortKey(effectiveAuthors) ?? '')

  const columns = [...Object.values(FIELD_COLUMNS).map((c) => c.column), 'author_sort']
  if (columns.every((c) => next[c] === null)) {
    await env.DB.prepare('DELETE FROM household_edition_overrides WHERE household_id = ? AND edition_id = ?').bind(user.householdId, editionId).run()
  } else {
    const placeholders = columns.map(() => '?').join(', ')
    const updates = columns.map((c) => `${c} = excluded.${c}`).join(', ')
    await env.DB.prepare(
      `INSERT INTO household_edition_overrides (household_id, edition_id, ${columns.join(', ')}, updated_by_user_id, updated_at)
       VALUES (?, ?, ${placeholders}, ?, ?)
       ON CONFLICT (household_id, edition_id) DO UPDATE SET ${updates},
         updated_by_user_id = excluded.updated_by_user_id, updated_at = excluded.updated_at`,
    )
      .bind(user.householdId, editionId, ...columns.map((c) => next[c]), user.id, Date.now())
      .run()
  }
  return getBookDetail(env, user, editionId)
}
