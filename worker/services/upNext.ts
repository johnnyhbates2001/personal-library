import type { PausedBook, ReadingStatus, UpNextEntry, UpNextResponse } from '../../shared/api'
import type { Env } from '../env'
import { listHouseholdMembers, type SessionUser } from '../db/users'
import { effective, PAGES_SQL } from '../db/editions'
import { HttpError, notFound } from '../lib/http'
import { borrowedFor } from './borrowings'

async function entriesFor(db: D1Database, householdId: string, userId: string): Promise<UpNextEntry[]> {
  const { results } = await db
    .prepare(
      `SELECT un.edition_id, un.position, un.added_at,
         ${effective('title')} AS title, ${effective('authors_text')} AS authors, ${effective('cover_url')} AS cover_url,
         COALESCE(rs.status, 'unread') AS status, rs.progress_page, ${PAGES_SQL} AS page_count
       FROM up_next_entries un
       JOIN editions e ON e.id = un.edition_id
       LEFT JOIN household_edition_overrides o ON o.household_id = ?1 AND o.edition_id = un.edition_id
       LEFT JOIN reading_states rs ON rs.user_id = un.user_id AND rs.edition_id = un.edition_id
       WHERE un.user_id = ?2
       ORDER BY un.position, un.added_at`,
    )
    .bind(householdId, userId)
    .all<{ edition_id: string; position: number; added_at: number; title: string; authors: string | null; cover_url: string | null; status: ReadingStatus; progress_page: number | null; page_count: number | null }>()
  return results.map((r) => ({
    editionId: r.edition_id,
    position: r.position,
    addedAt: r.added_at,
    title: r.title,
    authors: r.authors,
    coverUrl: r.cover_url,
    status: r.status,
    progressPage: r.status === 'reading' || r.status === 'paused' ? r.progress_page : null,
    pageCount: r.page_count,
  }))
}

/** Books you've put down for now, most recent first. */
async function pausedFor(db: D1Database, user: SessionUser): Promise<PausedBook[]> {
  const { results } = await db
    .prepare(
      `SELECT rs.edition_id, rs.progress_page, rs.updated_at,
         ${effective('title')} AS title, ${effective('authors_text')} AS authors, ${effective('cover_url')} AS cover_url, ${PAGES_SQL} AS page_count
       FROM reading_states rs
       JOIN editions e ON e.id = rs.edition_id
       LEFT JOIN household_edition_overrides o ON o.household_id = ?1 AND o.edition_id = rs.edition_id
       WHERE rs.user_id = ?2 AND rs.status = 'paused'
       ORDER BY rs.updated_at DESC`,
    )
    .bind(user.householdId, user.id)
    .all<{ edition_id: string; progress_page: number | null; updated_at: number; title: string; authors: string | null; cover_url: string | null; page_count: number | null }>()
  return results.map((r) => ({
    editionId: r.edition_id,
    title: r.title,
    authors: r.authors,
    coverUrl: r.cover_url,
    progressPage: r.progress_page,
    pageCount: r.page_count,
    pausedAt: r.updated_at,
  }))
}

/** Your own list, plus everyone else's in the household to look at (not change), and what you've paused. */
export async function getUpNext(env: Env, user: SessionUser): Promise<UpNextResponse> {
  const members = await listHouseholdMembers(env.DB, user.householdId)
  const [all, paused, borrowed] = await Promise.all([
    Promise.all(members.map(async (m) => ({ member: m, entries: await entriesFor(env.DB, user.householdId, m.id) }))),
    pausedFor(env.DB, user),
    borrowedFor(env.DB, user),
  ])
  return {
    mine: all.find((x) => x.member.id === user.id)?.entries ?? [],
    others: all.filter((x) => x.member.id !== user.id),
    paused,
    borrowed,
  }
}

export async function addToUpNext(env: Env, user: SessionUser, editionId: string): Promise<UpNextResponse> {
  try {
    // Appends to the end. The trigger rejects books not on the household shelf.
    await env.DB.prepare(
      `INSERT INTO up_next_entries (user_id, edition_id, position, added_at)
       VALUES (?1, ?2, COALESCE((SELECT MAX(position) FROM up_next_entries WHERE user_id = ?1), 0) + 1, ?3)`,
    )
      .bind(user.id, editionId, Date.now())
      .run()
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (message.includes('up_next_requires_library')) throw notFound('Only books in your library can go in Up Next.')
    if (/UNIQUE constraint failed|PRIMARY KEY/i.test(message)) throw new HttpError(409, 'conflict', 'That book is already in your Up Next.')
    if (/FOREIGN KEY/i.test(message)) throw notFound('We couldn’t find that book.')
    throw error
  }
  return getUpNext(env, user)
}

export async function removeFromUpNext(env: Env, user: SessionUser, editionId: string): Promise<UpNextResponse> {
  await env.DB.prepare('DELETE FROM up_next_entries WHERE user_id = ? AND edition_id = ?').bind(user.id, editionId).run()
  return getUpNext(env, user)
}

/** Replaces the order of the caller's list. The ids must be exactly the books
 *  currently on it, so a stale screen can't silently drop or resurrect entries. */
export async function reorderUpNext(env: Env, user: SessionUser, editionIds: string[]): Promise<UpNextResponse> {
  const { results } = await env.DB.prepare('SELECT edition_id FROM up_next_entries WHERE user_id = ?').bind(user.id).all<{ edition_id: string }>()
  const current = new Set(results.map((r) => r.edition_id))
  const proposed = new Set(editionIds)
  if (proposed.size !== editionIds.length || proposed.size !== current.size || editionIds.some((id) => !current.has(id))) {
    throw new HttpError(409, 'conflict', 'Your Up Next changed on another device. Refresh and try again.')
  }
  if (editionIds.length > 0) {
    await env.DB.batch(
      editionIds.map((id, index) =>
        env.DB.prepare('UPDATE up_next_entries SET position = ? WHERE user_id = ? AND edition_id = ?').bind(index + 1, user.id, id),
      ),
    )
  }
  return getUpNext(env, user)
}
