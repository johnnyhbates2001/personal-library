/**
 * Series: which books belong together, in what order, and what to read next.
 *
 * Wikidata says which series a work is in; Open Library adds a typical page count
 * per work (for books whose edition has none). Both are looked up in the background
 * for works Folio hasn't asked about yet, about 60 at a time, and again monthly.
 *
 * A household can also set or correct a book's series by hand (it's an ordinary
 * editable detail), and imports from Goodreads bring the series in their titles.
 */
import type { ReadingStatus, SeriesBook, SeriesResponse } from '../../shared/api'
import type { Env } from '../env'
import type { SessionUser } from '../db/users'
import { effective } from '../db/editions'
import { hitRateLimit } from '../lib/rateLimit'
import { notFound } from '../lib/http'
import { asArray, asRecord, getJson, type ProviderContext } from '../providers/http'
import { cleanText } from '../providers/normalise'
import { coverUrlFromId, olId } from '../providers/openLibrary'
import { authorCountries, seriesForTitles, seriesForWorks, seriesMembers, storySettings, surname, type SeriesMember } from '../providers/wikidata'
import { providerContext } from './catalog'
import type { NewRelease } from '../recommend/engine'

const DAY = 86_400_000
const RECHECK_AFTER = 30 * DAY
const BATCH = 60

// ─── Background enrichment ───────────────────────────────────────────────────────

/** Open Library's typical page count and first publication year for each work. */
async function workFacts(olWorkIds: string[], ctx: ProviderContext): Promise<Map<string, { pages: number | null; year: number | null }>> {
  const found = new Map<string, { pages: number | null; year: number | null }>()
  if (!olWorkIds.length) return found
  const q = `key:(${olWorkIds.map((id) => `/works/${id}`).join(' OR ')})`
  const data = asRecord(
    await getJson(`https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&fields=key,number_of_pages_median,first_publish_year&limit=${olWorkIds.length}`, ctx, 9000),
  )
  for (const doc of asArray(data?.docs).map(asRecord)) {
    const id = olId(doc?.key, 'W')
    if (!id) continue
    const pages = doc?.number_of_pages_median
    const year = doc?.first_publish_year
    found.set(id, {
      pages: typeof pages === 'number' && pages > 0 && pages < 50_000 ? Math.round(pages) : null,
      year: typeof year === 'number' && Number.isInteger(year) && year >= -3000 && year <= 3000 ? year : null,
    })
  }
  return found
}

/** Asks Wikidata and Open Library about works not checked recently. Returns how many were checked. */
export async function enrichWorks(env: Env, now = Date.now()): Promise<number> {
  const { results } = await env.DB.prepare(
    `SELECT w.id, w.ol_work_id, w.title, (SELECT e.authors_text FROM editions e WHERE e.work_id = w.id AND e.authors_text IS NOT NULL LIMIT 1) AS authors
     FROM works w WHERE w.ol_work_id IS NOT NULL AND (w.enriched_at IS NULL OR w.enriched_at < ?)
     ORDER BY w.enriched_at IS NOT NULL, w.enriched_at LIMIT ${BATCH}`,
  )
    .bind(now - RECHECK_AFTER)
    .all<{ id: string; ol_work_id: string; title: string; authors: string | null }>()
  if (!results.length) return 0
  const ctx = providerContext(env)
  const ids = results.map((r) => r.ol_work_id)
  const [series, pages] = await Promise.all([
    seriesForWorks(ids, ctx).catch(() => null),
    workFacts(ids, ctx).catch(() => null),
  ])
  // If Wikidata couldn't be reached, try again next time rather than recording "no series".
  if (!series) return 0
  // Wikidata often has a different Open Library work for the same book: try title and author.
  const unmatched = results.filter((w) => !series.has(w.ol_work_id))
  const byTitle = await seriesForTitles(
    unmatched.map((w) => ({ key: w.ol_work_id, title: w.title, author: w.authors?.split(',')[0] ?? null })),
    ctx,
  ).catch(() => null)
  if (!byTitle) return 0
  for (const [key, value] of byTitle) series.set(key, value)

  const statements = results.flatMap((w) => {
    const s = series.get(w.ol_work_id) ?? null
    const list = [
      env.DB.prepare(
        `UPDATE works SET series_qid = ?, series_name = ?, series_number = ?,
           page_count_median = COALESCE(?, page_count_median), first_publish_year = COALESCE(?, first_publish_year),
           enriched_at = ? WHERE id = ?`,
      ).bind(s?.qid ?? null, s?.name ?? null, s?.number ?? null, pages?.get(w.ol_work_id)?.pages ?? null, pages?.get(w.ol_work_id)?.year ?? null, now, w.id),
    ]
    // Editions take the work's series unless they already have one (from an import,
    // or an earlier lookup). Household corrections live elsewhere and always win.
    if (s) {
      list.push(
        env.DB.prepare('UPDATE editions SET series_name = ?, series_number = ? WHERE work_id = ? AND series_name IS NULL').bind(s.name, s.number, w.id),
      )
    }
    return list
  })
  await env.DB.batch(statements)
  return results.length
}

/** Looks up where authors are from, for those not checked recently. Returns how many were checked. */
export async function enrichAuthors(env: Env, now = Date.now()): Promise<number> {
  const { results } = await env.DB.prepare(
    `SELECT id, name, ol_author_id FROM authors WHERE wikidata_checked_at IS NULL OR wikidata_checked_at < ?
     ORDER BY wikidata_checked_at IS NOT NULL, wikidata_checked_at LIMIT 80`,
  )
    .bind(now - RECHECK_AFTER)
    .all<{ id: string; name: string; ol_author_id: string | null }>()
  if (!results.length) return 0
  const countries = await authorCountries(
    results.map((a) => ({ key: a.id, olId: a.ol_author_id, name: a.name })),
    providerContext(env),
  ).catch(() => null)
  // Wikidata unreachable: try again next time.
  if (!countries) return 0
  await env.DB.batch(
    results.map((a) => {
      const c = countries.get(a.id) ?? null
      return env.DB.prepare('UPDATE authors SET country_code = ?, country_name = ?, wikidata_checked_at = ? WHERE id = ?').bind(c?.code ?? null, c?.name ?? null, now, a.id)
    }),
  )
  return results.length
}

/** Looks up where works' stories are set, for those not checked recently. Returns how many were checked. */
export async function enrichSettings(env: Env, now = Date.now()): Promise<number> {
  const { results } = await env.DB.prepare(
    `SELECT w.id, w.ol_work_id, w.title, (SELECT e.authors_text FROM editions e WHERE e.work_id = w.id AND e.authors_text IS NOT NULL LIMIT 1) AS authors
     FROM works w WHERE w.ol_work_id IS NOT NULL AND (w.settings_checked_at IS NULL OR w.settings_checked_at < ?)
     ORDER BY w.settings_checked_at IS NOT NULL, w.settings_checked_at LIMIT ${BATCH}`,
  )
    .bind(now - RECHECK_AFTER)
    .all<{ id: string; ol_work_id: string; title: string; authors: string | null }>()
  if (!results.length) return 0
  const settings = await storySettings(
    results.map((w) => ({ key: w.id, olWorkId: w.ol_work_id, title: w.title, author: w.authors?.split(',')[0] ?? null })),
    providerContext(env),
  ).catch(() => null)
  // Wikidata unreachable: try again next time.
  if (!settings) return 0
  await env.DB.batch(
    results.map((w) => {
      const list = settings.get(w.id)
      return env.DB.prepare('UPDATE works SET settings = ?, settings_checked_at = ? WHERE id = ?').bind(list?.length ? JSON.stringify(list.slice(0, 12)) : null, now, w.id)
    }),
  )
  return results.length
}

/** Runs enrichment in the background if there's anything to do (at most every two minutes). */
export async function maybeEnrich(env: Env, ctx: ExecutionContext): Promise<void> {
  const since = Date.now() - RECHECK_AFTER
  const [works, authors, settings] = await env.DB.batch<{ ok: number }>([
    env.DB.prepare('SELECT 1 AS ok FROM works WHERE ol_work_id IS NOT NULL AND (enriched_at IS NULL OR enriched_at < ?) LIMIT 1').bind(since),
    env.DB.prepare('SELECT 1 AS ok FROM authors WHERE wikidata_checked_at IS NULL OR wikidata_checked_at < ? LIMIT 1').bind(since),
    env.DB.prepare('SELECT 1 AS ok FROM works WHERE ol_work_id IS NOT NULL AND (settings_checked_at IS NULL OR settings_checked_at < ?) LIMIT 1').bind(since),
  ])
  if (!works!.results.length && !authors!.results.length && !settings!.results.length) return
  if (!(await hitRateLimit(env, 'enrich-works', 1, 120))) return
  ctx.waitUntil(
    Promise.all([
      works!.results.length ? enrichWorks(env).catch((e) => console.error('enrichWorks failed', e)) : null,
      authors!.results.length ? enrichAuthors(env).catch((e) => console.error('enrichAuthors failed', e)) : null,
      settings!.results.length ? enrichSettings(env).catch((e) => console.error('enrichSettings failed', e)) : null,
    ]),
  )
}

// ─── Series lists ────────────────────────────────────────────────────────────────

interface MemberRow {
  ol_work_id: string
  position: string | null
  sort_key: number | null
  title: string
  authors: string | null
  cover_url: string | null
  ol_edition_id: string | null
  first_publish_year: number | null
}

/** A series' books from Wikidata, with covers and authors from Open Library. Cached for a month. */
export async function loadSeriesBooks(env: Env, qid: string, options: { fetch?: boolean } = {}): Promise<{ name: string | null; members: MemberRow[] }> {
  const fetched = await env.DB.prepare('SELECT name, fetched_at FROM series_fetches WHERE series_qid = ?').bind(qid).first<{ name: string | null; fetched_at: number }>()
  if (options.fetch !== false && (!fetched || fetched.fetched_at < Date.now() - RECHECK_AFTER)) {
    try {
      await refreshSeriesBooks(env, qid)
    } catch (error) {
      // Use what we have; ask again next time.
      if (!fetched) console.error('series lookup failed', error)
    }
  }
  const [{ results }, name] = await Promise.all([
    env.DB.prepare('SELECT * FROM series_books WHERE series_qid = ? ORDER BY sort_key IS NULL, sort_key, title').bind(qid).all<MemberRow>(),
    env.DB.prepare('SELECT name FROM series_fetches WHERE series_qid = ?').bind(qid).first<{ name: string | null }>(),
  ])
  return { name: name?.name ?? null, members: results }
}

async function refreshSeriesBooks(env: Env, qid: string) {
  const ctx = providerContext(env)
  const { name, members } = await seriesMembers(qid, ctx)
  const list = members.slice(0, 60)
  const docs = await findOnOpenLibrary(list, ctx)
  const now = Date.now()
  await env.DB.batch([
    env.DB.prepare('DELETE FROM series_books WHERE series_qid = ?').bind(qid),
    ...list.map((m) => {
      const doc = docs.get(m.item)
      const authors = asArray(doc?.author_name)
        .map((a) => cleanText(a, 200))
        .filter(Boolean)
        .slice(0, 3)
        .join(', ')
      // The Open Library work we found, else Wikidata's, else just the Wikidata item.
      const workId = olId(doc?.key, 'W') ?? m.olWorkId ?? `wd:${m.item}`
      return env.DB.prepare(
        `INSERT OR REPLACE INTO series_books (series_qid, ol_work_id, position, sort_key, title, authors, cover_url, ol_edition_id, first_publish_year)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        qid,
        workId,
        m.position,
        m.position === null ? null : Number(m.position),
        cleanText(doc?.title) ?? m.title,
        authors || m.author,
        coverUrlFromId(doc?.cover_i),
        olId(doc?.cover_edition_key, 'M'),
        typeof doc?.first_publish_year === 'number' ? doc.first_publish_year : null,
      )
    }),
    env.DB.prepare(
      `INSERT INTO series_fetches (series_qid, name, fetched_at) VALUES (?, ?, ?)
       ON CONFLICT (series_qid) DO UPDATE SET name = COALESCE(excluded.name, series_fetches.name), fetched_at = excluded.fetched_at`,
    ).bind(qid, name, now),
  ])
}

const squash = (s: unknown) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '')

/**
 * Covers and authors for a series' books, from Open Library: one search by title and
 * author (Open Library has duplicate works, so the best-known one wins), then by
 * Wikidata's work ids for any left over. Keyed by Wikidata item.
 */
async function findOnOpenLibrary(members: SeriesMember[], ctx: ProviderContext): Promise<Map<string, Record<string, unknown>>> {
  const found = new Map<string, Record<string, unknown>>()
  const fields = 'key,title,author_name,cover_i,cover_edition_key,first_publish_year,edition_count'
  const search = async (q: string, limit: number) => {
    const data = asRecord(await getJson(`https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&fields=${fields}&limit=${limit}`, ctx, 9000).catch(() => null))
    return asArray(data?.docs)
      .map(asRecord)
      .filter((d): d is Record<string, unknown> => !!d)
  }
  const author = members.map((m) => surname(m.author)).find(Boolean)
  if (author && members.length) {
    const titles = members.map((m) => JSON.stringify(m.title.split(':')[0]!.trim())).join(' OR ')
    const docs = (await search(`title:(${titles}) AND author:${JSON.stringify(author)}`, 100)).sort(
      (a, b) => (Number(b.edition_count) || 0) + (b.cover_i ? 1000 : 0) - ((Number(a.edition_count) || 0) + (a.cover_i ? 1000 : 0)),
    )
    for (const m of members) {
      const t = squash(m.title)
      const short = squash(m.title.split(':')[0])
      const doc = docs.find((d) => squash(d.title) === t) ?? docs.find((d) => squash(d.title) === short)
      if (doc) found.set(m.item, doc)
    }
  }
  const byId = members.filter((m) => !found.has(m.item) && m.olWorkId)
  if (byId.length) {
    const docs = await search(`key:(${byId.map((m) => `/works/${m.olWorkId}`).join(' OR ')})`, byId.length)
    for (const m of byId) {
      const doc = docs.find((d) => olId(d.key, 'W') === m.olWorkId)
      if (doc) found.set(m.item, doc)
    }
  }
  return found
}

// ─── What the household has from a series ────────────────────────────────────────

interface HouseholdBook {
  edition_id: string
  title: string
  authors: string | null
  cover_url: string | null
  series: string | null
  series_number: string | null
  ol_work_id: string | null
  series_qid: string | null
  owned: number
  my_status: ReadingStatus | null
  on_my_wishlist: number
}

/** Books this household knows (shelf, anyone's history, my wishlist) in a series, by Wikidata id or name. */
async function householdSeriesBooks(env: Env, user: SessionUser, match: { qid: string | null; name: string }): Promise<HouseholdBook[]> {
  const { results } = await env.DB.prepare(
    `WITH known AS (
       SELECT edition_id FROM library_items WHERE household_id = ?1
       UNION SELECT r.edition_id FROM reading_states r JOIN users u ON u.id = r.user_id WHERE u.household_id = ?1
       UNION SELECT edition_id FROM wishlist_items WHERE user_id = ?2
     )
     SELECT e.id AS edition_id, ${effective('title')} AS title, ${effective('authors_text')} AS authors, ${effective('cover_url')} AS cover_url,
       ${effective('series_name')} AS series, ${effective('series_number')} AS series_number, w.ol_work_id, w.series_qid,
       EXISTS (SELECT 1 FROM library_items li WHERE li.household_id = ?1 AND li.edition_id = e.id) AS owned,
       (SELECT status FROM reading_states rs WHERE rs.user_id = ?2 AND rs.edition_id = e.id) AS my_status,
       EXISTS (SELECT 1 FROM wishlist_items wi WHERE wi.user_id = ?2 AND wi.edition_id = e.id) AS on_my_wishlist
     FROM known k
     JOIN editions e ON e.id = k.edition_id
     LEFT JOIN works w ON w.id = e.work_id
     LEFT JOIN household_edition_overrides o ON o.household_id = ?1 AND o.edition_id = e.id
     WHERE lower(${effective('series_name')}) = lower(?3) OR (?4 IS NOT NULL AND w.series_qid = ?4 AND o.series_name IS NULL)`,
  )
    .bind(user.householdId, user.id, match.name, match.qid)
    .all<HouseholdBook>()
  return results
}

const sortKey = (position: string | null) => (position !== null && position !== '' && Number.isFinite(Number(position)) ? Number(position) : Infinity)

/** Wikidata's list merged with the household's own books: the household's edition wins for a slot. */
function mergeSeries(name: string, members: MemberRow[], household: HouseholdBook[]): SeriesBook[] {
  // Prefer the copy on the shelf, then one I've read, for each work or position.
  const rank = (b: HouseholdBook) => (b.owned ? 2 : 0) + (b.my_status ? 1 : 0)
  const mine = [...household].sort((a, b) => rank(b) - rank(a))
  const used = new Set<string>()
  const toBook = (b: HouseholdBook, position: string | null): SeriesBook => {
    used.add(b.edition_id)
    return {
      series: name,
      position: b.series_number ?? position,
      title: b.title,
      authors: b.authors,
      coverUrl: b.cover_url,
      editionId: b.edition_id,
      workId: b.ol_work_id,
      openLibraryEditionId: null,
      owned: !!b.owned,
      myStatus: b.my_status ?? 'unread',
      onMyWishlist: !!b.on_my_wishlist,
    }
  }
  const books: SeriesBook[] = []
  for (const m of members) {
    const match = mine.find((b) => !used.has(b.edition_id) && (b.ol_work_id === m.ol_work_id || (m.position !== null && b.series_number === m.position)))
    books.push(
      match
        ? toBook(match, m.position)
        : {
            series: name,
            position: m.position,
            title: m.title,
            authors: m.authors,
            coverUrl: m.cover_url,
            editionId: null,
            // Only a Wikidata item (no Open Library work found): the app offers a search instead.
            workId: /^OL\d+W$/.test(m.ol_work_id) ? m.ol_work_id : null,
            openLibraryEditionId: m.ol_edition_id,
            owned: false,
            myStatus: 'unread',
            onMyWishlist: false,
          },
    )
  }
  // Household books Wikidata doesn't list (or series typed in by hand).
  for (const b of mine) {
    if (used.has(b.edition_id)) continue
    // Another edition of a book already listed.
    if (b.series_number !== null && books.some((x) => x.position === b.series_number && x.editionId)) continue
    books.push(toBook(b, null))
  }
  return books.sort((a, b) => sortKey(a.position) - sortKey(b.position) || a.title.localeCompare(b.title))
}

/** "In this series" for a book: everything in its series, marking what you have and have read. */
export async function getSeriesForBook(env: Env, user: SessionUser, editionId: string): Promise<SeriesResponse> {
  const row = await env.DB.prepare(
    `SELECT ${effective('series_name')} AS series, o.series_name AS overridden, w.series_qid, w.series_name AS work_series
     FROM editions e
     LEFT JOIN works w ON w.id = e.work_id
     LEFT JOIN household_edition_overrides o ON o.household_id = ?1 AND o.edition_id = e.id
     WHERE e.id = ?2`,
  )
    .bind(user.householdId, editionId)
    .first<{ series: string | null; overridden: string | null; series_qid: string | null; work_series: string | null }>()
  if (!row?.series) throw notFound('This book isn’t in a series.')
  // Wikidata's list applies unless the household renamed this book's series.
  const qid = row.series_qid && (row.overridden === null || row.series.toLowerCase() === row.work_series?.toLowerCase()) ? row.series_qid : null
  const [members, household] = await Promise.all([
    qid ? loadSeriesBooks(env, qid).then((s) => s.members) : Promise.resolve([]),
    householdSeriesBooks(env, user, { qid, name: row.series }),
  ])
  return { name: row.series, books: mergeSeries(row.series, members, household) }
}

/**
 * For Discover: in each series where you've finished a numbered book, the next one
 * you haven't read (or started). Most recently active series first.
 */
export async function nextInSeries(env: Env, user: SessionUser, limit = 8): Promise<SeriesBook[]> {
  const { results } = await env.DB.prepare(
    `SELECT ${effective('series_name')} AS series, ${effective('series_number')} AS series_number, w.series_qid, o.series_name AS overridden,
       w.series_name AS work_series, r.status, COALESCE(r.finished_at, r.updated_at) AS at
     FROM reading_states r
     JOIN editions e ON e.id = r.edition_id
     LEFT JOIN works w ON w.id = e.work_id
     LEFT JOIN household_edition_overrides o ON o.household_id = ?1 AND o.edition_id = e.id
     WHERE r.user_id = ?2 AND r.status = 'read' AND ${effective('series_name')} IS NOT NULL
     ORDER BY at DESC`,
  )
    .bind(user.householdId, user.id)
    .all<{ series: string; series_number: string | null; series_qid: string | null; overridden: string | null; work_series: string | null; status: string; at: number }>()

  // The furthest point read in each series.
  const series = new Map<string, { name: string; qid: string | null; furthest: number }>()
  for (const r of results) {
    const key = r.series.toLowerCase()
    const position = sortKey(r.series_number)
    const qid = r.series_qid && (r.overridden === null || r.series.toLowerCase() === r.work_series?.toLowerCase()) ? r.series_qid : null
    const s = series.get(key)
    if (!s) series.set(key, { name: r.series, qid, furthest: position === Infinity ? -1 : position })
    else {
      if (position !== Infinity) s.furthest = Math.max(s.furthest, position)
      s.qid ??= qid
    }
  }

  const picks: SeriesBook[] = []
  // Each new series costs two outside requests: look up a few per visit, the rest next time.
  let lookups = 3
  for (const s of [...series.values()].slice(0, 12)) {
    if (s.furthest < 0 || picks.length >= limit) continue
    const [members, household] = await Promise.all([
      s.qid ? loadSeriesBooks(env, s.qid, { fetch: lookups-- > 0 }).then((x) => x.members) : Promise.resolve([]),
      householdSeriesBooks(env, user, { qid: s.qid, name: s.name }),
    ])
    const books = mergeSeries(s.name, members, household)
    // Already reading the next one: nothing to suggest.
    if (books.some((b) => b.myStatus === 'reading' && sortKey(b.position) > s.furthest)) continue
    // Main entries only (1, 2, 3...), not novellas numbered 2.5.
    const next = books.find((b) => {
      const k = sortKey(b.position)
      return k > s.furthest && Number.isInteger(k) && b.myStatus !== 'read'
    })
    if (next) picks.push(next)
  }
  return picks
}

/**
 * New books in series you've read or are reading: books in the series first
 * published since `sinceYear` (from Wikidata's list, with Open Library's dates),
 * leaving out `excludeWorkIds` (what you have, wished for, read or dismissed).
 * Series lists are refreshed monthly; a few stale ones are looked up per run.
 */
export async function newInSeries(env: Env, user: SessionUser, sinceYear: number, excludeWorkIds: Set<string>): Promise<NewRelease[]> {
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT w.series_qid, COALESCE(w.series_name, ${effective('series_name')}) AS series
     FROM reading_states r
     JOIN editions e ON e.id = r.edition_id
     JOIN works w ON w.id = e.work_id
     LEFT JOIN household_edition_overrides o ON o.household_id = ?1 AND o.edition_id = e.id
     WHERE r.user_id = ?2 AND r.status IN ('read', 'reading') AND w.series_qid IS NOT NULL
       AND (r.rating IS NULL OR r.rating >= 3)
     LIMIT 30`,
  )
    .bind(user.householdId, user.id)
    .all<{ series_qid: string; series: string | null }>()
  const found: NewRelease[] = []
  const maxYear = new Date().getUTCFullYear() + 1
  let lookups = 3
  const seen = new Set<string>()
  for (const s of results) {
    if (seen.has(s.series_qid)) continue
    seen.add(s.series_qid)
    const { name, members } = await loadSeriesBooks(env, s.series_qid, { fetch: lookups-- > 0 })
    const series = s.series ?? name
    for (const m of members) {
      if (m.first_publish_year === null || m.first_publish_year < sinceYear || m.first_publish_year > maxYear) continue
      if (!/^OL\d+W$/.test(m.ol_work_id) || excludeWorkIds.has(m.ol_work_id)) continue
      if (found.some((f) => f.workId === m.ol_work_id)) continue
      found.push({
        workId: m.ol_work_id,
        editionId: m.ol_edition_id,
        title: m.title,
        authors: m.authors,
        coverUrl: m.cover_url,
        year: m.first_publish_year,
        reason: series ? `New in ${series}${m.position ? ` (book ${m.position})` : ''}` : 'New in a series you read',
      })
    }
  }
  return found.slice(0, 8)
}
