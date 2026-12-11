/**
 * Reading sessions: the days you read a book, and how far you got.
 *
 * There's at most one session per person, book and day. Sessions come from two
 * places: moving your page forward records (or extends) today's session without
 * any extra step, and you can log a session by hand for any day, with how long you
 * read. Your current page follows your latest session.
 */
import type { LogSessionRequest, ReadingPace, ReadingSession, ReadingStatus } from '../../shared/api'
import type { Env } from '../env'
import type { SessionUser } from '../db/users'
import { PAGES_SQL } from '../db/editions'
import { badRequest, notFound } from '../lib/http'
import { newId } from '../lib/ids'
import { currentReadSince } from './rereads'

const DAY = 86_400_000
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

interface SessionRow {
  id: string
  day: string
  start_page: number | null
  end_page: number
  minutes: number | null
}

const toSession = (r: SessionRow): ReadingSession => ({
  id: r.id,
  day: r.day,
  startPage: r.start_page,
  endPage: r.end_page,
  pages: r.start_page === null ? null : r.end_page - r.start_page,
  minutes: r.minutes,
})

/** The UTC date of a timestamp, as YYYY-MM-DD. */
export const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** Midday (UTC) on a YYYY-MM-DD day: the timestamp Folio uses for "that day". */
export const middayOf = (day: string) => Date.parse(`${day}T12:00:00Z`)

/** A real calendar day from 1900 up to tomorrow (time zones run ahead of UTC). */
export function parseDay(value: unknown, field: string): string {
  if (typeof value !== 'string' || !DAY_RE.test(value) || isoDay(Date.parse(`${value}T00:00:00Z`) || 0) !== value) {
    throw badRequest(`${field} must be a date like 2026-12-10.`)
  }
  if (value < '1900-01-01' || value > isoDay(Date.now() + DAY)) throw badRequest(`${field} must be a date between 1900 and today.`)
  return value
}

/** The phone's "today", which may be a day either side of UTC's. Anything else is ignored. */
export function parseToday(value: unknown): string | null {
  if (typeof value !== 'string' || !DAY_RE.test(value)) return null
  const now = Date.now()
  return value >= isoDay(now - DAY) && value <= isoDay(now + DAY) ? value : null
}

export async function listMySessions(db: D1Database, userId: string, editionId: string): Promise<ReadingSession[]> {
  const { results } = await db
    .prepare('SELECT id, day, start_page, end_page, minutes FROM reading_sessions WHERE user_id = ? AND edition_id = ? ORDER BY day DESC')
    .bind(userId, editionId)
    .all<SessionRow>()
  return results.map(toSession)
}

async function sessionOn(db: D1Database, userId: string, editionId: string, day: string) {
  return db
    .prepare('SELECT id, day, start_page, end_page, minutes FROM reading_sessions WHERE user_id = ? AND edition_id = ? AND day = ?')
    .bind(userId, editionId, day)
    .first<SessionRow>()
}

/**
 * Records today's session after your page changes from `before` to `page`. The first
 * move of the day starts a session where you were (or at 0 for a book you've only
 * just started); later moves the same day extend it. Going back a few pages on a day
 * you hadn't read is a correction, not a session.
 */
export async function recordPageChange(
  env: Env,
  user: SessionUser,
  editionId: string,
  change: { before: number | null; page: number; startedNow: boolean; today: string },
): Promise<void> {
  const existing = await sessionOn(env.DB, user.id, editionId, change.today)
  const now = Date.now()
  if (existing) {
    const start = existing.start_page === null ? null : Math.min(existing.start_page, change.page)
    await env.DB.prepare('UPDATE reading_sessions SET start_page = ?, end_page = ?, updated_at = ? WHERE id = ?').bind(start, change.page, now, existing.id).run()
    return
  }
  const start = change.startedNow ? 0 : change.before
  if (start !== null && change.page <= start) return
  await env.DB.prepare(
    'INSERT INTO reading_sessions (id, user_id, edition_id, day, start_page, end_page, minutes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)',
  )
    .bind(newId(), user.id, editionId, change.today, start, change.page, now, now)
    .run()
}

/** Marking a book read finishes today's session at the last page, if you were tracking pages. */
export async function recordFinish(env: Env, user: SessionUser, editionId: string, before: number | null, today: string): Promise<void> {
  if (before === null) return
  const row = await env.DB.prepare(
    `SELECT ${PAGES_SQL} AS pages FROM editions e
     LEFT JOIN household_edition_overrides o ON o.household_id = ? AND o.edition_id = e.id WHERE e.id = ?`,
  )
    .bind(user.householdId, editionId)
    .first<{ pages: number | null }>()
  if (!row?.pages || row.pages <= before) return
  await recordPageChange(env, user, editionId, { before, page: row.pages, startedNow: false, today })
}

/** Forgets the sessions of the current read (an earlier read's sessions stay). */
export async function clearSessions(env: Env, user: SessionUser, editionId: string): Promise<void> {
  const since = await currentReadSince(env.DB, user.id, editionId)
  await env.DB.prepare('DELETE FROM reading_sessions WHERE user_id = ? AND edition_id = ? AND day > ?').bind(user.id, editionId, since).run()
}

/**
 * Logs (or corrects) the session for a day. Without a start page it starts where
 * your previous session ended. Logging a session on a book you haven't started
 * marks it as reading from that day; your current page follows your latest session
 * while you're reading. `replaces` moves an existing session to another day.
 */
export async function logSession(env: Env, user: SessionUser, editionId: string, input: LogSessionRequest & { replaces?: string }): Promise<void> {
  const edition = await env.DB.prepare('SELECT 1 AS ok FROM editions WHERE id = ?').bind(editionId).first()
  if (!edition) throw notFound('We couldn’t find that book.')
  const state = await env.DB.prepare('SELECT status, started_at, progress_page FROM reading_states WHERE user_id = ? AND edition_id = ?')
    .bind(user.id, editionId)
    .first<{ status: ReadingStatus; started_at: number | null; progress_page: number | null }>()

  if (input.replaces) {
    const old = await env.DB.prepare('SELECT id FROM reading_sessions WHERE id = ? AND user_id = ? AND edition_id = ?').bind(input.replaces, user.id, editionId).first()
    if (!old) throw notFound('That reading session has gone.')
  }

  let start = input.startPage
  if (start === undefined) {
    // Only this read's sessions: a re-read starts again from the beginning.
    const previous = await env.DB.prepare(
      'SELECT end_page FROM reading_sessions WHERE user_id = ? AND edition_id = ? AND day < ? AND day > ? AND id != ? ORDER BY day DESC LIMIT 1',
    )
      .bind(user.id, editionId, input.day, await currentReadSince(env.DB, user.id, editionId), input.replaces ?? '')
      .first<{ end_page: number }>()
    start = previous ? Math.min(previous.end_page, input.endPage) : state && state.status !== 'unread' ? null : 0
  }
  if (start !== null && start > input.endPage) throw badRequest('You can’t finish a session before the page you started on.')

  const now = Date.now()
  const statements = []
  if (input.replaces) statements.push(env.DB.prepare('DELETE FROM reading_sessions WHERE id = ?').bind(input.replaces))
  statements.push(
    env.DB.prepare(
      `INSERT INTO reading_sessions (id, user_id, edition_id, day, start_page, end_page, minutes, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)
       ON CONFLICT (user_id, edition_id, day) DO UPDATE SET start_page = ?5, end_page = ?6, minutes = ?7, updated_at = ?8`,
    ).bind(newId(), user.id, editionId, input.day, start, input.endPage, input.minutes ?? null, now),
  )

  const dayStart = middayOf(input.day)
  if (!state || state.status === 'unread') {
    // Reading it now: from the day of this session.
    statements.push(
      env.DB.prepare(
        `INSERT INTO reading_states (user_id, edition_id, status, started_at, progress_page, updated_at) VALUES (?1, ?2, 'reading', ?3, ?4, ?5)
         ON CONFLICT (user_id, edition_id) DO UPDATE SET status = 'reading', started_at = ?3, finished_at = NULL, progress_page = ?4, updated_at = ?5`,
      ).bind(user.id, editionId, Math.min(dayStart, now), input.endPage, now),
    )
  } else if (state.status !== 'read') {
    // Your page is wherever your latest session ended; a session before you "started"
    // moves the start back. Logging a session on a paused or abandoned book picks it up again.
    statements.push(
      env.DB.prepare(
        `UPDATE reading_states SET
           status = 'reading', finished_at = NULL,
           progress_page = (SELECT end_page FROM reading_sessions WHERE user_id = ?1 AND edition_id = ?2 ORDER BY day DESC LIMIT 1),
           started_at = CASE WHEN started_at IS NULL OR started_at > ?3 THEN ?3 ELSE started_at END,
           updated_at = ?4
         WHERE user_id = ?1 AND edition_id = ?2`,
      ).bind(user.id, editionId, Math.min(dayStart, now), now),
    )
  }
  await env.DB.batch(statements)
}

/** Removes one of your sessions. Returns its book. */
export async function deleteSession(env: Env, user: SessionUser, sessionId: string): Promise<string> {
  const row = await env.DB.prepare('SELECT edition_id FROM reading_sessions WHERE id = ? AND user_id = ?').bind(sessionId, user.id).first<{ edition_id: string }>()
  if (!row) throw notFound('That reading session has gone.')
  await env.DB.prepare('DELETE FROM reading_sessions WHERE id = ?').bind(sessionId).run()
  return row.edition_id
}

/**
 * How many pages a day you usually read, counting days you didn't read.
 *
 * From sessions when there are at least three with a known page count in the last
 * four weeks: the pages they add up to, over the days from the first of them to
 * today (at least a week, so one busy weekend doesn't promise too much). Otherwise
 * the median over your last dozen finished books with start and finish dates and a
 * page count, where a book finished the day it was started counts as one day; that
 * needs at least two books.
 */
export async function readingPace(env: Env, user: SessionUser, now = Date.now()): Promise<ReadingPace | null> {
  const since = isoDay(now - 27 * DAY)
  const { results: sessions } = await env.DB.prepare(
    'SELECT day, end_page - start_page AS pages FROM reading_sessions WHERE user_id = ? AND day >= ? AND start_page IS NOT NULL ORDER BY day',
  )
    .bind(user.id, since)
    .all<{ day: string; pages: number }>()
  if (sessions.length >= 3) {
    const pages = sessions.reduce((n, s) => n + s.pages, 0)
    const span = Math.max(7, Math.round((Date.parse(`${isoDay(now)}T00:00:00Z`) - Date.parse(`${sessions[0]!.day}T00:00:00Z`)) / DAY) + 1)
    if (pages > 0) return { pagesPerDay: Math.round((pages / span) * 10) / 10, basis: 'sessions', count: sessions.length }
  }

  const { results } = await env.DB.prepare(
    `SELECT rs.started_at, rs.finished_at, ${PAGES_SQL} AS pages
     FROM reading_states rs
     JOIN editions e ON e.id = rs.edition_id
     LEFT JOIN household_edition_overrides o ON o.household_id = ?2 AND o.edition_id = e.id
     WHERE rs.user_id = ?1 AND rs.status = 'read' AND rs.started_at IS NOT NULL AND rs.finished_at >= rs.started_at
     ORDER BY rs.finished_at DESC LIMIT 12`,
  )
    .bind(user.id, user.householdId)
    .all<{ started_at: number; finished_at: number; pages: number | null }>()
  const rates = results
    .filter((r) => r.pages)
    .map((r) => r.pages! / Math.max(1, Math.round((r.finished_at - r.started_at) / DAY)))
    .sort((a, b) => a - b)
  if (rates.length < 2) return null
  const mid = rates.length / 2
  const median = rates.length % 2 ? rates[Math.floor(mid)]! : (rates[mid - 1]! + rates[mid]!) / 2
  return { pagesPerDay: Math.round(median * 10) / 10, basis: 'books', count: rates.length }
}
