/**
 * Books we've borrowed: the other direction of lending. A borrowing is one person's,
 * from a library or a friend, with an optional due date; giving it back keeps it as
 * history. A borrowed book isn't on the household shelf, but its page, your reading
 * status and Up Next's "Borrowed" list all work for it.
 */
import type { BookDetail, BorrowedBook, Borrowing, ReadingStatus } from '../../shared/api'
import type { Env } from '../env'
import type { SessionUser } from '../db/users'
import { effective, PAGES_SQL } from '../db/editions'
import { HttpError, notFound } from '../lib/http'
import { newId } from '../lib/ids'
import { getBookDetail } from './library'

interface Row {
  id: string
  user_id: string
  lender: string
  borrowed_at: number
  due_on: string | null
  returned_at: number | null
  note: string | null
}

const toBorrowing = (r: Row): Borrowing => ({
  id: r.id,
  userId: r.user_id,
  lender: r.lender,
  borrowedAt: r.borrowed_at,
  dueOn: r.due_on,
  returnedAt: r.returned_at,
  note: r.note,
})

/** The household's borrowings of a book: open ones, then the last few given back. */
export async function listBorrowings(db: D1Database, householdId: string, editionId: string): Promise<Borrowing[]> {
  const { results } = await db
    .prepare(
      `SELECT id, user_id, lender, borrowed_at, due_on, returned_at, note FROM borrowings
       WHERE household_id = ? AND edition_id = ? ORDER BY returned_at IS NOT NULL, COALESCE(returned_at, borrowed_at) DESC LIMIT 6`,
    )
    .bind(householdId, editionId)
    .all<Row>()
  return results.map(toBorrowing)
}

export async function borrowBook(env: Env, user: SessionUser, editionId: string, input: { lender: string; dueOn: string | null; note: string | null }): Promise<BookDetail> {
  const edition = await env.DB.prepare('SELECT 1 AS ok FROM editions WHERE id = ?').bind(editionId).first()
  if (!edition) throw notFound('We couldn’t find that book.')
  const now = Date.now()
  try {
    await env.DB.prepare(
      `INSERT INTO borrowings (id, household_id, user_id, edition_id, lender, borrowed_at, due_on, note, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?6, ?6)`,
    )
      .bind(newId(), user.householdId, user.id, editionId, input.lender, now, input.dueOn, input.note)
      .run()
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) throw new HttpError(409, 'conflict', 'You’ve already borrowed this book.')
    throw error
  }
  return getBookDetail(env, user, editionId, { force: true })
}

async function requireMine(env: Env, user: SessionUser, borrowingId: string) {
  const row = await env.DB.prepare('SELECT edition_id FROM borrowings WHERE id = ? AND user_id = ?').bind(borrowingId, user.id).first<{ edition_id: string }>()
  // Your housemate's borrowing reads as missing: only the borrower changes it.
  if (!row) throw notFound('That borrowing isn’t yours, or it’s gone.')
  return row.edition_id
}

/** Change the lender, due date or note. `undefined` leaves a field as it is. */
export async function updateBorrowing(
  env: Env,
  user: SessionUser,
  borrowingId: string,
  changes: { lender?: string; dueOn?: string | null; note?: string | null },
): Promise<BookDetail> {
  const editionId = await requireMine(env, user, borrowingId)
  await env.DB.prepare(
    `UPDATE borrowings SET lender = COALESCE(?1, lender),
       due_on = CASE WHEN ?2 THEN ?3 ELSE due_on END,
       note = CASE WHEN ?4 THEN ?5 ELSE note END, updated_at = ?6
     WHERE id = ?7`,
  )
    .bind(changes.lender ?? null, changes.dueOn !== undefined ? 1 : 0, changes.dueOn ?? null, changes.note !== undefined ? 1 : 0, changes.note ?? null, Date.now(), borrowingId)
    .run()
  return getBookDetail(env, user, editionId, { force: true })
}

/** Given back: kept as history. */
export async function returnBorrowing(env: Env, user: SessionUser, borrowingId: string): Promise<BookDetail> {
  const editionId = await requireMine(env, user, borrowingId)
  const now = Date.now()
  await env.DB.prepare('UPDATE borrowings SET returned_at = ?, updated_at = ? WHERE id = ? AND returned_at IS NULL').bind(now, now, borrowingId).run()
  return getBookDetail(env, user, editionId, { force: true })
}

/** Removes a borrowing entered by mistake. */
export async function deleteBorrowing(env: Env, user: SessionUser, borrowingId: string): Promise<BookDetail> {
  const editionId = await requireMine(env, user, borrowingId)
  await env.DB.prepare('DELETE FROM borrowings WHERE id = ?').bind(borrowingId).run()
  return getBookDetail(env, user, editionId, { force: true })
}

/** Your open borrowings for Up Next, soonest due first (no due date last). */
export async function borrowedFor(db: D1Database, user: SessionUser): Promise<BorrowedBook[]> {
  const { results } = await db
    .prepare(
      `SELECT b.id, b.edition_id, b.lender, b.borrowed_at, b.due_on,
         ${effective('title')} AS title, ${effective('authors_text')} AS authors, ${effective('cover_url')} AS cover_url, ${PAGES_SQL} AS page_count,
         COALESCE(rs.status, 'unread') AS status, rs.progress_page
       FROM borrowings b
       JOIN editions e ON e.id = b.edition_id
       LEFT JOIN household_edition_overrides o ON o.household_id = ?1 AND o.edition_id = e.id
       LEFT JOIN reading_states rs ON rs.user_id = b.user_id AND rs.edition_id = b.edition_id
       WHERE b.user_id = ?2 AND b.returned_at IS NULL
       ORDER BY b.due_on IS NULL, b.due_on, b.borrowed_at`,
    )
    .bind(user.householdId, user.id)
    .all<{
      id: string
      edition_id: string
      lender: string
      borrowed_at: number
      due_on: string | null
      title: string
      authors: string | null
      cover_url: string | null
      page_count: number | null
      status: ReadingStatus
      progress_page: number | null
    }>()
  return results.map((r) => ({
    borrowingId: r.id,
    editionId: r.edition_id,
    title: r.title,
    authors: r.authors,
    coverUrl: r.cover_url,
    lender: r.lender,
    borrowedAt: r.borrowed_at,
    dueOn: r.due_on,
    status: r.status,
    progressPage: r.status === 'reading' || r.status === 'paused' ? r.progress_page : null,
    pageCount: r.page_count,
  }))
}

/** Who the household has borrowed from, most recent first: suggestions when borrowing again. */
export async function listLenders(env: Env, user: SessionUser): Promise<string[]> {
  const { results } = await env.DB.prepare(
    'SELECT lender, MAX(borrowed_at) AS at FROM borrowings WHERE household_id = ? GROUP BY lower(lender) ORDER BY at DESC LIMIT 8',
  )
    .bind(user.householdId)
    .all<{ lender: string }>()
  return results.map((r) => r.lender)
}
