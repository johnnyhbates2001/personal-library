/**
 * "You'd like this": suggesting a book to a housemate, with a line of your own.
 * It waits at the top of their Discover until they dismiss it or have read it.
 */
import type { BookDetail, BookSuggestion, ReadingStatus, SuggestionsResponse } from '../../shared/api'
import type { Env } from '../env'
import { listHouseholdMembers, type SessionUser } from '../db/users'
import { effective } from '../db/editions'
import { badRequest, HttpError, notFound } from '../lib/http'
import { newId } from '../lib/ids'
import { getBookDetail } from './library'

interface Row {
  id: string
  from_user_id: string
  to_user_id: string
  message: string | null
  created_at: number
}

const toSuggestion = (r: Row): BookSuggestion => ({ id: r.id, fromUserId: r.from_user_id, toUserId: r.to_user_id, message: r.message, createdAt: r.created_at })

/** Open suggestions of a book that you sent or received. */
export async function listBookSuggestions(db: D1Database, userId: string, editionId: string): Promise<BookSuggestion[]> {
  const { results } = await db
    .prepare(
      `SELECT id, from_user_id, to_user_id, message, created_at FROM book_suggestions
       WHERE edition_id = ?1 AND dismissed_at IS NULL AND (from_user_id = ?2 OR to_user_id = ?2) ORDER BY created_at DESC`,
    )
    .bind(editionId, userId)
    .all<Row>()
  return results.map(toSuggestion)
}

export async function suggestBook(env: Env, user: SessionUser, editionId: string, input: { toUserId: string; message: string | null }): Promise<BookDetail> {
  await getBookDetail(env, user, editionId) // 404 unless the household can see it
  if (input.toUserId === user.id) throw badRequest('Suggest it to your housemate, not yourself.')
  const members = await listHouseholdMembers(env.DB, user.householdId)
  const to = members.find((m) => m.id === input.toUserId)
  if (!to) throw badRequest('That person isn’t in your household.')
  try {
    await env.DB.prepare(
      'INSERT INTO book_suggestions (id, household_id, from_user_id, to_user_id, edition_id, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
      .bind(newId(), user.householdId, user.id, to.id, editionId, input.message, Date.now())
      .run()
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) throw new HttpError(409, 'conflict', `You’ve already suggested this to ${to.displayName}.`)
    throw error
  }
  return getBookDetail(env, user, editionId, { force: true })
}

/** Suggestions for you, newest first. Books you've since read or given up on drop off. */
export async function listReceived(env: Env, user: SessionUser): Promise<SuggestionsResponse> {
  const { results } = await env.DB.prepare(
    `SELECT s.id, s.from_user_id, s.to_user_id, s.message, s.created_at, s.edition_id,
       ${effective('title')} AS title, ${effective('authors_text')} AS authors, ${effective('cover_url')} AS cover_url,
       EXISTS (SELECT 1 FROM library_items li WHERE li.household_id = ?1 AND li.edition_id = s.edition_id) AS owned,
       EXISTS (SELECT 1 FROM wishlist_items wi WHERE wi.user_id = ?2 AND wi.edition_id = s.edition_id) AS wished,
       EXISTS (SELECT 1 FROM up_next_entries un WHERE un.user_id = ?2 AND un.edition_id = s.edition_id) AS queued,
       COALESCE(rs.status, 'unread') AS status
     FROM book_suggestions s
     JOIN editions e ON e.id = s.edition_id
     LEFT JOIN household_edition_overrides o ON o.household_id = ?1 AND o.edition_id = e.id
     LEFT JOIN reading_states rs ON rs.user_id = ?2 AND rs.edition_id = s.edition_id
     WHERE s.to_user_id = ?2 AND s.household_id = ?1 AND s.dismissed_at IS NULL
       AND COALESCE(rs.status, 'unread') NOT IN ('read', 'did_not_finish')
     ORDER BY s.created_at DESC LIMIT 20`,
  )
    .bind(user.householdId, user.id)
    .all<Row & { edition_id: string; title: string; authors: string | null; cover_url: string | null; owned: number; wished: number; queued: number; status: ReadingStatus }>()
  return {
    received: results.map((r) => ({
      ...toSuggestion(r),
      editionId: r.edition_id,
      title: r.title,
      authors: r.authors,
      coverUrl: r.cover_url,
      owned: !!r.owned,
      onMyWishlist: !!r.wished,
      inMyUpNext: !!r.queued,
      myStatus: r.status,
    })),
  }
}

/** Dismissed by the person it was for, or taken back by the person who sent it. */
export async function dismissSuggestion(env: Env, user: SessionUser, suggestionId: string): Promise<void> {
  const { meta } = await env.DB.prepare('UPDATE book_suggestions SET dismissed_at = ? WHERE id = ? AND dismissed_at IS NULL AND (to_user_id = ? OR from_user_id = ?)')
    .bind(Date.now(), suggestionId, user.id, user.id)
    .run()
  if (!meta.changes) throw notFound('That suggestion has gone.')
}
