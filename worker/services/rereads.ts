/**
 * Re-reads. Your reading state is the current (or latest) read of a book; each
 * earlier finished read is kept in `past_reads` with its own dates and the rating
 * you gave it then, so reading a book again never loses the first time.
 */
import type { BookDetail, PastRead, ReadingStatus } from '../../shared/api'
import type { Env } from '../env'
import type { SessionUser } from '../db/users'
import { badRequest, notFound } from '../lib/http'
import { newId } from '../lib/ids'
import { getBookDetail } from './library'

/** Marking a book read and then reading within this long is a correction, not a re-read. */
const CORRECTION_WINDOW = 60 * 60_000

interface StateRow {
  status: ReadingStatus
  started_at: number | null
  finished_at: number | null
  rating: number | null
}

export async function listPastReads(db: D1Database, userId: string, editionId: string): Promise<PastRead[]> {
  const { results } = await db
    .prepare(
      `SELECT id, started_at, finished_at, rating FROM past_reads WHERE user_id = ? AND edition_id = ?
       ORDER BY finished_at IS NULL, finished_at DESC, created_at DESC`,
    )
    .bind(userId, editionId)
    .all<{ id: string; started_at: number | null; finished_at: number | null; rating: number | null }>()
  return results.map((r) => ({ id: r.id, startedAt: r.started_at, finishedAt: r.finished_at, rating: r.rating }))
}

/**
 * The day your latest earlier read ended (YYYY-MM-DD), or '' when there isn't one.
 * Reading sessions after it belong to the current read.
 */
export async function currentReadSince(db: D1Database, userId: string, editionId: string): Promise<string> {
  const row = await db
    .prepare('SELECT MAX(finished_at) AS at FROM past_reads WHERE user_id = ? AND edition_id = ?')
    .bind(userId, editionId)
    .first<{ at: number | null }>()
  return row?.at ? new Date(row.at).toISOString().slice(0, 10) : ''
}

/** Two days before a timestamp's UTC day, so "day > it" includes that day on the reader's phone, wherever they are. */
const isoDayBefore = (ms: number) => new Date(Date.parse(new Date(ms).toISOString().slice(0, 10)) - 2 * 86_400_000).toISOString().slice(0, 10)

async function stateOf(db: D1Database, userId: string, editionId: string) {
  return db
    .prepare('SELECT status, started_at, finished_at, rating FROM reading_states WHERE user_id = ? AND edition_id = ?')
    .bind(userId, editionId)
    .first<StateRow>()
}

/**
 * Whether moving a read book to "reading" starts a re-read: it does unless you only
 * marked it read a moment ago (then you're putting a mistake right).
 */
export function isReread(before: Pick<StateRow, 'status' | 'finished_at'> | null, next: ReadingStatus, now = Date.now()): boolean {
  return before?.status === 'read' && next === 'reading' && before.finished_at !== null && now - before.finished_at > CORRECTION_WINDOW
}

/** Keeps the current finished read as an earlier one. */
export function archiveStatement(db: D1Database, userId: string, editionId: string, state: StateRow) {
  return db
    .prepare('INSERT INTO past_reads (id, user_id, edition_id, started_at, finished_at, rating, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(newId(), userId, editionId, state.started_at !== null && state.finished_at !== null && state.started_at > state.finished_at ? null : state.started_at, state.finished_at, state.rating, Date.now())
}

/** "Read it again": the finished read is kept, and a new one starts today. */
export async function startReread(env: Env, user: SessionUser, editionId: string): Promise<BookDetail> {
  const state = await stateOf(env.DB, user.id, editionId)
  if (state?.status !== 'read') throw badRequest('Only a book you’ve read can be read again.')
  const now = Date.now()
  await env.DB.batch([
    archiveStatement(env.DB, user.id, editionId, state),
    env.DB.prepare(
      `UPDATE reading_states SET status = 'reading', started_at = ?, finished_at = NULL, progress_page = NULL, updated_at = ?
       WHERE user_id = ? AND edition_id = ?`,
    ).bind(now, now, user.id, editionId),
  ])
  return getBookDetail(env, user, editionId, { force: true })
}

/**
 * "Not re-reading after all": the latest earlier read becomes the current one again,
 * and the sessions you logged since it ended are dropped.
 */
export async function cancelReread(env: Env, user: SessionUser, editionId: string): Promise<BookDetail> {
  const state = await stateOf(env.DB, user.id, editionId)
  const latest = (await listPastReads(env.DB, user.id, editionId))[0]
  if (!state || state.status === 'read' || state.status === 'unread' || !latest) throw badRequest('You aren’t re-reading this book.')
  // The re-read's sessions: from the day it started, and after the earlier read ended.
  const since = [await currentReadSince(env.DB, user.id, editionId), state.started_at === null ? '' : isoDayBefore(state.started_at)].sort().at(-1)!
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE reading_states SET status = 'read', started_at = ?, finished_at = ?, rating = COALESCE(?, rating), progress_page = NULL, updated_at = ?
       WHERE user_id = ? AND edition_id = ?`,
    ).bind(latest.startedAt, latest.finishedAt, latest.rating, Date.now(), user.id, editionId),
    ...(since ? [env.DB.prepare('DELETE FROM reading_sessions WHERE user_id = ? AND edition_id = ? AND day > ?').bind(user.id, editionId, since)] : []),
    env.DB.prepare('DELETE FROM past_reads WHERE id = ?').bind(latest.id),
  ])
  return getBookDetail(env, user, editionId, { force: true })
}

/** An earlier read you remember, e.g. "at school": dates and a rating are optional. */
export async function addPastRead(
  env: Env,
  user: SessionUser,
  editionId: string,
  read: { startedAt: number | null; finishedAt: number | null; rating: number | null },
): Promise<BookDetail> {
  await getBookDetail(env, user, editionId)
  const state = await stateOf(env.DB, user.id, editionId)
  if (!state || state.status === 'unread') throw badRequest('Mark the book as read (or reading) first.')
  if (read.startedAt !== null && read.finishedAt !== null && read.startedAt > read.finishedAt) throw badRequest('You can’t finish a book before you start it.')
  if (read.finishedAt !== null && read.finishedAt > Date.now() + 86_400_000) throw badRequest('That read can’t end in the future.')
  await env.DB.prepare('INSERT INTO past_reads (id, user_id, edition_id, started_at, finished_at, rating, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(newId(), user.id, editionId, read.startedAt, read.finishedAt, read.rating, Date.now())
    .run()
  return getBookDetail(env, user, editionId, { force: true })
}

/** Removes one of your earlier reads. Returns the book. */
export async function deletePastRead(env: Env, user: SessionUser, readId: string): Promise<BookDetail> {
  const row = await env.DB.prepare('SELECT edition_id FROM past_reads WHERE id = ? AND user_id = ?').bind(readId, user.id).first<{ edition_id: string }>()
  if (!row) throw notFound('That read has gone.')
  await env.DB.prepare('DELETE FROM past_reads WHERE id = ?').bind(readId).run()
  return getBookDetail(env, user, row.edition_id, { force: true })
}
