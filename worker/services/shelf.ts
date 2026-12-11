/**
 * Around the house: where each copy lives, and picking something to read next.
 */
import { SPECIAL_TAGS, type BookDetail, type LocationsResponse, type PickLength, type PickResponse, type SpecialTag } from '../../shared/api'
import type { Env } from '../env'
import type { SessionUser } from '../db/users'
import { getCopy, householdPlace } from '../db/library'
import { effective, PAGES_SQL } from '../db/editions'
import { notFound } from '../lib/http'
import { getBookDetail } from './library'
import { matchPlaceToShelf } from './bookshelves'


/** Anyone in the household can say where a copy is, whoever owns it. A place
 *  someone has used before keeps its spelling ("living room" files with "Living room"). */
export async function setCopyLocation(env: Env, user: SessionUser, copyId: string, location: string | null): Promise<BookDetail> {
  const copy = await getCopy(env.DB, user.householdId, copyId)
  if (!copy) throw notFound('That copy isn’t in your library.')
  const place = await householdPlace(env.DB, user.householdId, location)
  await env.DB.prepare('UPDATE library_items SET location = ?, updated_at = ? WHERE id = ?').bind(place, Date.now(), copyId).run()
  // Typing a shelf's name puts it on that shelf; any other place takes it off its shelf.
  await matchPlaceToShelf(env, user, copyId, place)
  return getBookDetail(env, user, copy.edition_id)
}

/** Marks a copy as special (signed, a first edition…) with an optional note, or
 *  clears it with no tags and no note. Anyone in the household can. */
export async function setCopySpecial(env: Env, user: SessionUser, copyId: string, tags: SpecialTag[], note: string | null): Promise<BookDetail> {
  const copy = await getCopy(env.DB, user.householdId, copyId)
  if (!copy) throw notFound('That copy isn’t in your library.')
  // Stored in a fixed order, so the same tags always read the same way.
  const stored = SPECIAL_TAGS.filter((t) => tags.includes(t)).join(',') || null
  await env.DB.prepare('UPDATE library_items SET special_tags = ?, special_note = ?, updated_at = ? WHERE id = ?').bind(stored, note, Date.now(), copyId).run()
  return getBookDetail(env, user, copy.edition_id)
}

export async function listLocations(env: Env, user: SessionUser): Promise<LocationsResponse> {
  const [places, unplaced] = await env.DB.batch<{ name: string | null; count: number }>([
    env.DB.prepare(
      `SELECT MIN(location) AS name, COUNT(*) AS count FROM library_items
       WHERE household_id = ? AND location IS NOT NULL
       GROUP BY location COLLATE NOCASE ORDER BY count DESC, name COLLATE NOCASE`,
    ).bind(user.householdId),
    env.DB.prepare('SELECT NULL AS name, COUNT(*) AS count FROM library_items WHERE household_id = ? AND location IS NULL').bind(user.householdId),
  ])
  return {
    locations: places!.results.map((r) => ({ name: r.name!, count: r.count })),
    unplaced: unplaced!.results[0]?.count ?? 0,
  }
}

// ─── Pick our next read ──────────────────────────────────────────────────────────

export interface PickOptions {
  /** "me": unread by me. "both": nobody in the household has read or started it. */
  who: 'me' | 'both'
  length: PickLength
  location: string | null
  /** Books already shown, so "Another" doesn't repeat them. */
  exclude: string[]
}

const LENGTHS: Record<PickLength, string> = {
  any: '1',
  short: 'pages < 250',
  medium: 'pages BETWEEN 250 AND 450',
  long: 'pages > 450',
}

/**
 * One random unread book from the shelf. Skips books that are all lent out, and
 * books partway through a series you haven't read the earlier books of.
 */
export async function pickNextRead(env: Env, user: SessionUser, options: PickOptions): Promise<PickResponse> {
  const params: unknown[] = [user.householdId, user.id]
  const param = (value: unknown) => {
    params.push(value)
    return `?${params.length}`
  }
  const unread =
    options.who === 'both'
      ? `NOT EXISTS (SELECT 1 FROM reading_states r JOIN users u ON u.id = r.user_id
           WHERE u.household_id = ?1 AND r.edition_id = c.edition_id AND r.status IN ('reading', 'read'))`
      : `NOT EXISTS (SELECT 1 FROM reading_states r WHERE r.user_id = ?2 AND r.edition_id = c.edition_id AND r.status IN ('reading', 'read'))`
  const place = options.location ? `AND EXISTS (SELECT 1 FROM library_items pl WHERE pl.household_id = ?1 AND pl.edition_id = c.edition_id AND pl.location = ${param(options.location)} COLLATE NOCASE)` : ''
  const exclude = options.exclude.length ? `AND c.edition_id NOT IN (${options.exclude.map(param).join(', ')})` : ''

  const sql = `
    WITH c AS (
      SELECT li.edition_id,
        json_group_array(li.location) FILTER (WHERE li.location IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM loans l WHERE l.copy_id = li.id AND l.returned_at IS NULL)) AS locations,
        SUM(NOT EXISTS (SELECT 1 FROM loans l WHERE l.copy_id = li.id AND l.returned_at IS NULL)) AS at_home
      FROM library_items li WHERE li.household_id = ?1 GROUP BY li.edition_id
    ),
    b AS (
      SELECT c.edition_id, c.locations, ${effective('title')} AS title, ${effective('authors_text')} AS authors,
        ${effective('cover_url')} AS cover_url, ${PAGES_SQL} AS pages,
        ${effective('series_name')} AS series, ${effective('series_number')} AS series_number,
        EXISTS (SELECT 1 FROM up_next_entries un WHERE un.user_id = ?2 AND un.edition_id = c.edition_id) AS in_up_next
      FROM c
      JOIN editions e ON e.id = c.edition_id
      LEFT JOIN household_edition_overrides o ON o.household_id = ?1 AND o.edition_id = c.edition_id
      WHERE c.at_home > 0 AND ${unread} ${place} ${exclude}
    )
    SELECT %COLUMNS% FROM b
    WHERE ${LENGTHS[options.length]}
      -- Book 3 of a series only once you've read an earlier one (or it's the first you have).
      AND NOT (b.series IS NOT NULL AND CAST(b.series_number AS REAL) > 1 AND EXISTS (
        SELECT 1 FROM editions e2
        LEFT JOIN household_edition_overrides o2 ON o2.household_id = ?1 AND o2.edition_id = e2.id
        WHERE lower((CASE WHEN o2.series_name IS NULL THEN e2.series_name ELSE NULLIF(o2.series_name, '') END)) = lower(b.series)
          AND CAST((CASE WHEN o2.series_number IS NULL THEN e2.series_number ELSE NULLIF(o2.series_number, '') END) AS REAL) < CAST(b.series_number AS REAL)
      ) AND NOT EXISTS (
        SELECT 1 FROM reading_states r2
        JOIN editions e3 ON e3.id = r2.edition_id
        LEFT JOIN household_edition_overrides o3 ON o3.household_id = ?1 AND o3.edition_id = e3.id
        WHERE r2.user_id = ?2 AND r2.status = 'read'
          AND lower((CASE WHEN o3.series_name IS NULL THEN e3.series_name ELSE NULLIF(o3.series_name, '') END)) = lower(b.series)
          AND CAST((CASE WHEN o3.series_number IS NULL THEN e3.series_number ELSE NULLIF(o3.series_number, '') END) AS REAL) < CAST(b.series_number AS REAL)
      ))`

  const [picked, count] = await env.DB.batch<Record<string, unknown>>([
    env.DB.prepare(`${sql.replace('%COLUMNS%', '*')} ORDER BY RANDOM() LIMIT 1`).bind(...params),
    env.DB.prepare(sql.replace('%COLUMNS%', 'COUNT(*) AS n')).bind(...params),
  ])
  const r = picked!.results[0]
  return {
    matches: (count!.results[0]?.n as number) ?? 0,
    book: r
      ? {
          editionId: r.edition_id as string,
          title: r.title as string,
          authors: (r.authors as string | null) ?? null,
          coverUrl: (r.cover_url as string | null) ?? null,
          pageCount: (r.pages as number | null) ?? null,
          series: (r.series as string | null) ?? null,
          seriesNumber: (r.series as string | null) ? ((r.series_number as string | null) ?? null) : null,
          locations: [...new Set(JSON.parse((r.locations as string | null) ?? '[]') as string[])],
          inMyUpNext: r.in_up_next === 1,
        }
      : null,
  }
}
