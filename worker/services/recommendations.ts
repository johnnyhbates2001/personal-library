/**
 * Discover: personal book recommendations.
 *
 * Picks are worked out from the person's own ratings, statuses and lists (see
 * recommend/engine.ts), using free Open Library data and, if NYT_API_KEY is set,
 * the NYT bestseller lists. They're stored per person and recomputed when older
 * than a day or when the person's ratings or lists have changed. Opening Discover
 * then shows the stored picks at once while new ones are worked out in the background.
 */
import { maybeEnrich, newInSeries, nextInSeries } from './series'
import type { HouseholdPick, NewReleaseBook, RecommendationsResponse, RecommendedBook, TogetherPick } from '../../shared/api'
import type { Env } from '../env'
import { listHouseholdMembers, type SessionUser } from '../db/users'
import { effective } from '../db/editions'
import { badRequest } from '../lib/http'
import { enforceRateLimit } from '../lib/rateLimit'
import { buildTaste, bookKey, likedAuthors, normaliseSubjects, pickNewReleases, scoreCandidates, searchSubjects, sharedPicks, topEntries, type Candidate, type Pick, type NewRelease, type SharedCandidate, type TasteBook } from '../recommend/engine'
import { fetchWorkSubjects, nytBestsellerKeys, searchCandidates, weeklyTrending, type DiscoverQuery } from '../providers/discover'
import { providerContext } from './catalog'
import type { ReadingStatus } from '../../shared/api'

const STALE_AFTER_MS = 24 * 60 * 60 * 1000
/** A computation that started this recently is still running (or died); don't start another. */
const BUSY_FOR_MS = 2 * 60 * 1000
/** Subjects fetched per run for books saved before subjects were stored. Keeps each
 *  run well inside the Workers free plan's limit on outgoing requests. */
const SUBJECT_BACKFILL_PER_RUN = 10

// ISO 639-1 (Folio) → MARC (Open Library search's language filter).
export const ISO_TO_MARC: Record<string, string> = {
  en: 'eng', fr: 'fre', de: 'ger', es: 'spa', it: 'ita', pt: 'por', nl: 'dut', sv: 'swe', no: 'nor', da: 'dan',
  fi: 'fin', pl: 'pol', cs: 'cze', hu: 'hun', ru: 'rus', uk: 'ukr', el: 'gre', tr: 'tur', ar: 'ara', he: 'heb',
  hi: 'hin', ja: 'jpn', zh: 'chi', ko: 'kor', cy: 'wel', ga: 'gle',
}

const LATIN_SCRIPT = new Set(['eng', 'fre', 'ger', 'spa', 'ita', 'por', 'dut', 'swe', 'nor', 'dan', 'fin', 'pol', 'cze', 'hun', 'tur', 'wel', 'gle'])

const WORK_ID = /^OL\d{1,12}W$/

// ─── Reading the person's shelf ─────────────────────────────────────────────────

interface ShelfRow {
  edition_id: string
  title: string
  cover_url: string | null
  authors_text: string | null
  language: string | null
  work_row_id: string | null
  ol_work_id: string | null
  subjects: string | null
  subjects_fetched_at: number | null
  status: ReadingStatus | null
  rating: number | null
  on_wishlist: number
  in_up_next: number
  owned_by_me: number
  in_household: number
  authors_json: string | null
}

async function loadShelf(db: D1Database, userId: string, householdId: string): Promise<ShelfRow[]> {
  const { results } = await db
    .prepare(
      `WITH relevant AS (
         SELECT edition_id FROM reading_states WHERE user_id = ?1
         UNION SELECT edition_id FROM wishlist_items WHERE user_id = ?1
         UNION SELECT edition_id FROM up_next_entries WHERE user_id = ?1
         UNION SELECT edition_id FROM library_items WHERE household_id = ?2
       )
       SELECT e.id AS edition_id, ${effective('title')} AS title, ${effective('cover_url')} AS cover_url, ${effective('authors_text')} AS authors_text, ${effective('language')} AS language,
         w.id AS work_row_id, w.ol_work_id, w.subjects, w.subjects_fetched_at,
         r.status, r.rating,
         EXISTS (SELECT 1 FROM wishlist_items wi WHERE wi.user_id = ?1 AND wi.edition_id = e.id) AS on_wishlist,
         EXISTS (SELECT 1 FROM up_next_entries u WHERE u.user_id = ?1 AND u.edition_id = e.id) AS in_up_next,
         EXISTS (SELECT 1 FROM library_items li WHERE li.household_id = ?2 AND li.edition_id = e.id AND li.owner_user_id = ?1) AS owned_by_me,
         EXISTS (SELECT 1 FROM library_items li WHERE li.household_id = ?2 AND li.edition_id = e.id) AS in_household,
         (SELECT json_group_array(json_object('key', COALESCE(a.ol_author_id, 'name:' || lower(a.name)), 'name', a.name))
            FROM edition_authors ea JOIN authors a ON a.id = ea.author_id WHERE ea.edition_id = e.id) AS authors_json
       FROM relevant
       JOIN editions e ON e.id = relevant.edition_id
       LEFT JOIN works w ON w.id = e.work_id
       LEFT JOIN household_edition_overrides o ON o.household_id = ?2 AND o.edition_id = e.id
       LEFT JOIN reading_states r ON r.user_id = ?1 AND r.edition_id = e.id`,
    )
    .bind(userId, householdId)
    .all<ShelfRow>()
  return results
}

function parseJsonArray<T>(text: string | null): T[] {
  if (!text) return []
  try {
    const value = JSON.parse(text) as unknown
    return Array.isArray(value) ? (value as T[]) : []
  } catch {
    return []
  }
}

function toTasteBook(row: ShelfRow): TasteBook {
  return {
    title: row.title,
    authors: parseJsonArray<{ key: string; name: string }>(row.authors_json).filter((a) => a && a.key && a.name),
    subjects: parseJsonArray<string>(row.subjects).filter((s) => typeof s === 'string'),
    rating: row.rating,
    status: row.status,
    onWishlist: !!row.on_wishlist,
    inUpNext: !!row.in_up_next,
    ownedByMe: !!row.owned_by_me,
  }
}

/** Fetches subjects for works saved before Folio stored them (a few per run). */
async function backfillSubjects(env: Env, rows: ShelfRow[]) {
  const ctx = providerContext(env)
  const missing = new Map<string, string>() // work row id → OL work id
  for (const row of rows) {
    if (row.work_row_id && row.ol_work_id && row.subjects_fetched_at === null) missing.set(row.work_row_id, row.ol_work_id)
  }
  const batch = [...missing].slice(0, SUBJECT_BACKFILL_PER_RUN)
  if (!batch.length) return
  const now = Date.now()
  const fetched = await Promise.all(
    batch.map(async ([rowId, olWorkId]) => ({ rowId, subjects: await fetchWorkSubjects(olWorkId, ctx).catch(() => undefined) })),
  )
  const updates = fetched
    .filter((f) => f.subjects !== undefined) // a network failure: try again next time
    .map((f) =>
      env.DB.prepare('UPDATE works SET subjects = ?, subjects_fetched_at = ? WHERE id = ?').bind(JSON.stringify(f.subjects ?? []), now, f.rowId),
    )
  if (updates.length) await env.DB.batch(updates)
  const byRow = new Map(fetched.map((f) => [f.rowId, f.subjects]))
  for (const row of rows) {
    const subjects = row.work_row_id ? byRow.get(row.work_row_id) : undefined
    if (subjects) row.subjects = JSON.stringify(subjects)
  }
}

/**
 * Changes whenever something that shapes the person's taste changes: a rating, a
 * status, their wishlist, or what the household owns.
 */
async function fingerprint(db: D1Database, user: SessionUser): Promise<string> {
  const row = await db
    .prepare(
      `SELECT
         (SELECT COUNT(*) || ':' || IFNULL(SUM(IFNULL(rating, 0)), 0) || ':' || IFNULL(MAX(updated_at), 0) FROM reading_states WHERE user_id = ?1)
         || '|' || (SELECT COUNT(*) || ':' || IFNULL(MAX(added_at), 0) FROM wishlist_items WHERE user_id = ?1)
         || '|' || (SELECT COUNT(*) || ':' || IFNULL(MAX(added_at), 0) FROM library_items WHERE household_id = ?2) AS fp`,
    )
    .bind(user.id, user.householdId)
    .first<{ fp: string }>()
  return row?.fp ?? ''
}

// ─── Working out picks ───────────────────────────────────────────────────────────

const quoteless = (s: string) => s.replace(/["\\]/g, '')

function buildQueries(taste: ReturnType<typeof buildTaste>, languages: string[], now: Date): DiscoverQuery[] {
  const lang = languages.length ? ` language:(${languages.join(' OR ')})` : ''
  const queries: DiscoverQuery[] = []
  // More by the authors they like most.
  for (const [key, author] of topEntries(taste.authors, 3)) {
    const q = key.startsWith('name:') ? `author:"${quoteless(author.label)}"` : `author_key:${key}`
    queries.push({ q: q + lang, sort: 'rating', limit: 12, trending: false })
  }
  // The best-rated books in their favourite subjects.
  const subjects = searchSubjects(taste, 5).map(quoteless)
  for (const s of subjects) queries.push({ q: `subject:"${s}" ratings_count:[10 TO *]${lang}`, sort: 'rating', limit: 20, trending: false })
  // What readers want right now, recent books only, in their top subjects.
  const year = now.getUTCFullYear()
  for (const s of subjects.slice(0, 3)) {
    queries.push({ q: `subject:"${s}" first_publish_year:[${year - 3} TO *]${lang}`, sort: 'want_to_read', limit: 15, trending: true })
  }
  if (subjects.length) {
    queries.push({ q: `subject:(${subjects.slice(0, 3).map((s) => `"${s}"`).join(' OR ')})${lang}`, sort: 'trending', limit: 20, trending: true })
  }
  return queries
}

/** Works out and stores fresh picks for one person. */
export async function computeRecommendations(env: Env, user: SessionUser): Promise<void> {
  const db = env.DB
  const now = new Date()
  await db
    .prepare(
      `INSERT INTO recommendation_runs (user_id, started_at) VALUES (?1, ?2)
       ON CONFLICT (user_id) DO UPDATE SET started_at = excluded.started_at`,
    )
    .bind(user.id, now.getTime())
    .run()

  try {
    const fp = await fingerprint(db, user)
    const rows = await loadShelf(db, user.id, user.householdId)
    await backfillSubjects(env, rows)

    const books = rows.map(toTasteBook)
    const taste = buildTaste(books)

    // Leave out anything the household owns, they've wished for, rated or read, or dismissed.
    const excludeWorkIds = new Set<string>()
    const excludeBookKeys = new Set<string>()
    const languages = new Set<string>()
    for (const [i, row] of rows.entries()) {
      const counts = row.in_household || row.on_wishlist || row.rating !== null || row.status === 'read' || row.status === 'reading'
      if (counts) {
        if (row.ol_work_id) excludeWorkIds.add(row.ol_work_id)
        excludeBookKeys.add(bookKey(row.title, row.authors_text))
      }
      const marc = row.language ? ISO_TO_MARC[row.language] : undefined
      if (marc && (books[i]!.rating ?? 3) >= 3) languages.add(marc)
    }
    const { results: dismissed } = await db.prepare('SELECT ol_work_id FROM recommendation_dismissals WHERE user_id = ?').bind(user.id).all<{ ol_work_id: string }>()
    for (const d of dismissed) excludeWorkIds.add(d.ol_work_id)

    const ctx = providerContext(env)
    let candidates: Candidate[]
    let releases: NewRelease[] | null = null
    const sinceYear = now.getUTCFullYear() - 1
    if (taste.personalised) {
      const watch = newReleaseQueries(taste, sinceYear)
      const [results, recent, known] = await Promise.all([
        Promise.all(buildQueries(taste, [...languages].sort(), now).map((q) => searchCandidates(q, ctx))),
        Promise.all(watch.map((w) => searchCandidates(w.recent, ctx))),
        Promise.all(watch.map((w) => searchCandidates(w.known, ctx))),
      ])
      candidates = mergeCandidates(results.flat())
      // Nothing back at all (Open Library down, say): keep what was found before.
      if (recent.some((r) => r.length)) {
        const olderBookKeys = new Set(
          known
            .flat()
            .filter((c) => c.year !== null && c.year < sinceYear)
            .map((c) => bookKey(c.title, c.authorNames.length ? [...new Set(c.authorNames)].join(', ') : null)),
        )
        releases = pickNewReleases(taste, recent.flat(), { excludeWorkIds, excludeBookKeys, sinceYear, olderBookKeys, languages })
      }
    } else {
      candidates = await weeklyTrending(ctx)
    }
    // New books in series you read: from the cached series lists, so they don't depend on Open Library's search.
    const seriesReleases = taste.personalised ? await newInSeries(env, user, sinceYear, excludeWorkIds).catch(() => []) : []
    const nytBookKeys = await nytBestsellerKeys(env.NYT_API_KEY, ctx)
    // Unless they read books in another script, leave out titles in one.
    const latinOnly = [...languages].every((l) => LATIN_SCRIPT.has(l))
    const picks = scoreCandidates(taste, candidates, { excludeWorkIds, excludeBookKeys, nytBookKeys, latinOnly, now })

    // A failed run (no candidates at all) keeps the previous picks rather than wiping them.
    const statements: D1PreparedStatement[] = []
    if (candidates.length) {
      statements.push(db.prepare('DELETE FROM recommendations WHERE user_id = ?').bind(user.id))
      const byWork = new Map(candidates.map((c) => [c.workId, c]))
      for (const [rank, p] of picks.entries()) statements.push(insertPick(db, user.id, rank, p, byWork.get(p.workId)))
    }
    const found = [...(releases ?? []), ...seriesReleases.filter((r) => !releases?.some((x) => x.workId === r.workId))]
    if (found.length || releases) {
      // Found before: keep when it was found and whether it's been seen.
      for (const r of found) {
        statements.push(
          db
            .prepare(
              `INSERT INTO new_releases (user_id, ol_work_id, title, authors, cover_url, year, ol_edition_id, reason, found_at)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
               ON CONFLICT (user_id, ol_work_id) DO UPDATE SET title = excluded.title, authors = excluded.authors, cover_url = excluded.cover_url,
                 year = excluded.year, ol_edition_id = excluded.ol_edition_id, reason = excluded.reason`,
            )
            .bind(user.id, r.workId, r.title, r.authors, r.coverUrl, r.year, r.editionId, r.reason, now.getTime()),
        )
      }
      // Only a full run (Open Library answered) decides what's no longer new.
      if (releases) {
        const keep = found.map((r) => r.workId)
        statements.push(
          db
            .prepare(`DELETE FROM new_releases WHERE user_id = ? AND (year < ? OR ol_work_id NOT IN (${keep.map(() => '?').join(', ') || "''"}))`)
            .bind(user.id, sinceYear, ...keep),
        )
      }
    }
    statements.push(
      db
        .prepare(
          `UPDATE recommendation_runs SET computed_at = ?2, started_at = NULL, fingerprint = ?3, personalised = ?4 WHERE user_id = ?1`,
        )
        .bind(user.id, candidates.length ? now.getTime() : null, candidates.length ? fp : null, taste.personalised ? 1 : 0),
    )
    await db.batch(statements)
  } catch (error) {
    await db.prepare('UPDATE recommendation_runs SET started_at = NULL WHERE user_id = ?').bind(user.id).run()
    throw error
  }
}

/**
 * For each of the four authors they like best: their newest books since last year,
 * and their best-known books, to tell a new book from a reissue of an old one.
 */
function newReleaseQueries(taste: ReturnType<typeof buildTaste>, sinceYear: number): { recent: DiscoverQuery; known: DiscoverQuery }[] {
  return likedAuthors(taste, 4).map(([key, author]) => {
    const who = key.startsWith('name:') ? `author:"${quoteless(author.label)}"` : `author_key:${key}`
    return {
      recent: { q: `${who} first_publish_year:[${sinceYear} TO *]`, sort: 'new', limit: 20, trending: false },
      known: { q: who, sort: 'editions', limit: 100, trending: false },
    }
  })
}

/** The same work found by several queries: keep one, trending if any of them was. */
function mergeCandidates(candidates: Candidate[]): Candidate[] {
  const byWork = new Map<string, Candidate>()
  for (const c of candidates) {
    const existing = byWork.get(c.workId)
    if (!existing) byWork.set(c.workId, { ...c })
    else if (c.trending) existing.trending = true
  }
  return [...byWork.values()]
}

/** What a pick is about, kept so it can be weighed against a housemate's taste later. */
interface PickFacts {
  authorKeys: string[]
  authorNames: string[]
  subjects: string[]
}

function insertPick(db: D1Database, userId: string, rank: number, p: Pick, c: Candidate | undefined): D1PreparedStatement {
  const facts: PickFacts | null = c ? { authorKeys: c.authorKeys, authorNames: c.authorNames, subjects: normaliseSubjects(c.subjects, 20) } : null
  return db
    .prepare(
      `INSERT OR REPLACE INTO recommendations
         (user_id, ol_work_id, rank, title, authors, cover_url, first_publish_year, ol_edition_id, reason, badge, score, facts)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(userId, p.workId, rank, p.title, p.authors, p.coverUrl, p.year, p.editionId, p.reason, p.badge, p.score, facts && JSON.stringify(facts))
}

// ─── Reading picks ───────────────────────────────────────────────────────────────

async function storedPicks(db: D1Database, user: SessionUser): Promise<RecommendedBook[]> {
  // Re-checked on every read, so a book added or dismissed a moment ago disappears at once.
  const { results } = await db
    .prepare(
      `SELECT r.ol_work_id, r.ol_edition_id, r.title, r.authors, r.cover_url, r.first_publish_year, r.reason, r.badge
       FROM recommendations r
       WHERE r.user_id = ?1
         AND NOT EXISTS (SELECT 1 FROM recommendation_dismissals d WHERE d.user_id = ?1 AND d.ol_work_id = r.ol_work_id)
         AND NOT EXISTS (
           SELECT 1 FROM works w JOIN editions e ON e.work_id = w.id
           WHERE w.ol_work_id = r.ol_work_id
             AND (EXISTS (SELECT 1 FROM library_items li WHERE li.household_id = ?2 AND li.edition_id = e.id)
               OR EXISTS (SELECT 1 FROM wishlist_items wi WHERE wi.user_id = ?1 AND wi.edition_id = e.id))
         )
       ORDER BY r.rank`,
    )
    .bind(user.id, user.householdId)
    .all<{
      ol_work_id: string
      ol_edition_id: string | null
      title: string
      authors: string | null
      cover_url: string | null
      first_publish_year: number | null
      reason: string
      badge: RecommendedBook['badge']
    }>()
  return results.map((r) => ({
    workId: r.ol_work_id,
    openLibraryEditionId: r.ol_edition_id,
    title: r.title,
    authors: r.authors,
    coverUrl: r.cover_url,
    year: r.first_publish_year,
    reason: r.reason,
    badge: r.badge,
  }))
}

/** Books on the shelf a housemate rated 4–5 stars that you haven't read, started or lined up. */
async function householdPicks(db: D1Database, user: SessionUser): Promise<HouseholdPick[]> {
  const { results } = await db
    .prepare(
      `SELECT e.id AS edition_id, ${effective('title')} AS title, ${effective('authors_text')} AS authors, ${effective('cover_url')} AS cover_url,
         r.user_id, r.rating
       FROM reading_states r
       JOIN users u ON u.id = r.user_id AND u.household_id = ?2 AND u.id != ?1
       JOIN editions e ON e.id = r.edition_id
       LEFT JOIN household_edition_overrides o ON o.household_id = ?2 AND o.edition_id = e.id
       WHERE r.rating >= 4
         AND EXISTS (SELECT 1 FROM library_items li WHERE li.household_id = ?2 AND li.edition_id = e.id)
         AND NOT EXISTS (
           SELECT 1 FROM reading_states m WHERE m.user_id = ?1 AND m.edition_id = e.id
             AND (m.status IN ('read', 'reading') OR m.rating IS NOT NULL)
         )
         AND NOT EXISTS (SELECT 1 FROM up_next_entries n WHERE n.user_id = ?1 AND n.edition_id = e.id)
       ORDER BY r.rating DESC, r.updated_at DESC
       LIMIT 12`,
    )
    .bind(user.id, user.householdId)
    .all<{ edition_id: string; title: string; authors: string | null; cover_url: string | null; user_id: string; rating: number }>()
  return results.map((r) => ({ editionId: r.edition_id, title: r.title, authors: r.authors, coverUrl: r.cover_url, memberId: r.user_id, rating: r.rating }))
}

/**
 * Books you and a housemate would both like: from the shelf (unread by both of you)
 * and from either person's stored picks, weighed against both tastes. No new requests
 * to Open Library: stored picks keep their authors and subjects for this.
 */
async function togetherPicks(db: D1Database, user: SessionUser): Promise<RecommendationsResponse['together']> {
  const others = (await listHouseholdMembers(db, user.householdId)).filter((m) => m.id !== user.id)
  if (!others.length) return []
  const mine = await loadShelf(db, user.id, user.householdId)
  const myTaste = buildTaste(mine.map(toTasteBook))
  if (!myTaste.personalised) return []

  const groups: RecommendationsResponse['together'] = []
  for (const other of others) {
    const theirs = await loadShelf(db, other.id, user.householdId)
    const theirTaste = buildTaste(theirs.map(toTasteBook))
    if (!theirTaste.personalised) continue

    // Anything either of you has started, rated, wished for or dismissed is out.
    const started = (r: ShelfRow) => r.rating !== null || r.status === 'read' || r.status === 'reading'
    const startedEditions = new Set([...mine, ...theirs].filter(started).map((r) => r.edition_id))
    const knownWorks = new Set<string>()
    const knownKeys = new Set<string>()
    for (const r of [...mine, ...theirs]) {
      if (!(r.in_household || r.on_wishlist || started(r))) continue
      if (r.ol_work_id) knownWorks.add(r.ol_work_id)
      knownKeys.add(bookKey(r.title, r.authors_text))
    }
    const [stored, dismissed] = await db.batch<Record<string, unknown>>([
      db.prepare('SELECT ol_work_id, title, authors, cover_url, facts FROM recommendations WHERE user_id IN (?1, ?2) AND facts IS NOT NULL ORDER BY rank').bind(user.id, other.id),
      db.prepare('SELECT ol_work_id FROM recommendation_dismissals WHERE user_id IN (?1, ?2)').bind(user.id, other.id),
    ])
    for (const d of dismissed.results) knownWorks.add(d.ol_work_id as string)

    const books = new Map<string, TogetherPick>()
    const candidates: SharedCandidate[] = []
    for (const r of mine) {
      if (!r.in_household || startedEditions.has(r.edition_id)) continue
      const authors = parseJsonArray<{ key: string; name: string }>(r.authors_json)
      const id = `e:${r.edition_id}`
      if (books.has(id)) continue
      books.set(id, { editionId: r.edition_id, workId: null, title: r.title, authors: r.authors_text, coverUrl: r.cover_url, reason: '' })
      candidates.push({ id, authorKeys: authors.map((a) => a.key), authorNames: authors.map((a) => a.name), subjects: parseJsonArray<string>(r.subjects) })
    }
    for (const r of stored.results) {
      const workId = r.ol_work_id as string
      const id = `w:${workId}`
      if (books.has(id) || knownWorks.has(workId) || knownKeys.has(bookKey(r.title as string, r.authors as string | null))) continue
      let facts: PickFacts
      try {
        facts = JSON.parse(r.facts as string) as PickFacts
      } catch {
        continue
      }
      books.set(id, { editionId: null, workId, title: r.title as string, authors: (r.authors as string | null) ?? null, coverUrl: (r.cover_url as string | null) ?? null, reason: '' })
      candidates.push({ id, authorKeys: facts.authorKeys ?? [], authorNames: facts.authorNames ?? [], subjects: facts.subjects ?? [] })
    }

    const picks = sharedPicks(myTaste, theirTaste, candidates)
    if (picks.length) groups.push({ memberId: other.id, books: picks.map((p) => ({ ...books.get(p.id)!, reason: p.reason })) })
  }
  return groups
}

/** Only books still new to you: not since added, wished for or dismissed. */
const STILL_NEW = `NOT EXISTS (SELECT 1 FROM recommendation_dismissals d WHERE d.user_id = ?1 AND d.ol_work_id = n.ol_work_id)
  AND NOT EXISTS (
    SELECT 1 FROM works w JOIN editions e ON e.work_id = w.id
    WHERE w.ol_work_id = n.ol_work_id
      AND (EXISTS (SELECT 1 FROM library_items li WHERE li.household_id = ?2 AND li.edition_id = e.id)
        OR EXISTS (SELECT 1 FROM wishlist_items wi WHERE wi.user_id = ?1 AND wi.edition_id = e.id)
        OR EXISTS (SELECT 1 FROM reading_states rs WHERE rs.user_id = ?1 AND rs.edition_id = e.id))
  )`

async function storedNewReleases(db: D1Database, user: SessionUser): Promise<NewReleaseBook[]> {
  const { results } = await db
    .prepare(
      `SELECT n.ol_work_id, n.ol_edition_id, n.title, n.authors, n.cover_url, n.year, n.reason, n.seen_at FROM new_releases n
       WHERE n.user_id = ?1 AND ${STILL_NEW}
       ORDER BY n.year DESC, n.found_at DESC LIMIT 12`,
    )
    .bind(user.id, user.householdId)
    .all<{ ol_work_id: string; ol_edition_id: string | null; title: string; authors: string | null; cover_url: string | null; year: number; reason: string; seen_at: number | null }>()
  return results.map((r) => ({
    workId: r.ol_work_id,
    openLibraryEditionId: r.ol_edition_id,
    title: r.title,
    authors: r.authors,
    coverUrl: r.cover_url,
    year: r.year,
    reason: r.reason,
    isNew: r.seen_at === null,
  }))
}

/** How many new releases haven't been shown yet: for the dot on Discover. */
export async function countUnseenNewReleases(env: Env, user: SessionUser): Promise<number> {
  const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM new_releases n WHERE n.user_id = ?1 AND n.seen_at IS NULL AND ${STILL_NEW}`)
    .bind(user.id, user.householdId)
    .first<{ n: number }>()
  return row?.n ?? 0
}

async function respond(env: Env, user: SessionUser, refreshing: boolean): Promise<RecommendationsResponse> {
  const db = env.DB
  const [picks, newReleases, fromHousehold, together, run, series, dismissed] = await Promise.all([
    storedPicks(db, user),
    storedNewReleases(db, user),
    householdPicks(db, user),
    togetherPicks(db, user).catch((error) => {
      console.warn('Books for both failed', error)
      return []
    }),
    db.prepare('SELECT computed_at, personalised FROM recommendation_runs WHERE user_id = ?').bind(user.id).first<{ computed_at: number | null; personalised: number }>(),
    nextInSeries(env, user).catch((error) => {
      console.warn('Next in series failed', error)
      return []
    }),
    db.prepare('SELECT ol_work_id FROM recommendation_dismissals WHERE user_id = ?').bind(user.id).all<{ ol_work_id: string }>(),
  ])
  const notForMe = new Set(dismissed.results.map((d) => d.ol_work_id))
  const nextUp = series.filter((b) => !b.workId || b.editionId || !notForMe.has(b.workId))
  // A book that's next in a series is shown there, not twice.
  const seriesWorks = new Set(nextUp.map((b) => b.workId).filter(Boolean))
  // …and a book for both of you is shown there, not again under your own picks.
  for (const group of together) for (const b of group.books) if (b.workId) seriesWorks.add(b.workId)
  // …and so is a new release.
  for (const b of newReleases) seriesWorks.add(b.workId)
  // Shown now, so no longer news (they keep their badge in this response).
  if (newReleases.some((b) => b.isNew)) await db.prepare('UPDATE new_releases SET seen_at = ? WHERE user_id = ? AND seen_at IS NULL').bind(Date.now(), user.id).run()
  return {
    picks: picks.filter((p) => !seriesWorks.has(p.workId)),
    fromHousehold,
    together,
    newReleases,
    generatedAt: run?.computed_at ?? null,
    personalised: !!run?.personalised,
    refreshing,
    nextInSeries: nextUp,
  }
}

// ─── Entry points ────────────────────────────────────────────────────────────────

export async function getRecommendations(env: Env, ctx: ExecutionContext, user: SessionUser): Promise<RecommendationsResponse> {
  const db = env.DB
  const now = Date.now()
  const [run, fp] = await Promise.all([
    db.prepare('SELECT computed_at, started_at, fingerprint FROM recommendation_runs WHERE user_id = ?').bind(user.id).first<{ computed_at: number | null; started_at: number | null; fingerprint: string | null }>(),
    fingerprint(db, user),
  ])
  const busy = !!run?.started_at && now - run.started_at < BUSY_FOR_MS
  const fresh = !!run?.computed_at && now - run.computed_at < STALE_AFTER_MS && run.fingerprint === fp

  await maybeEnrich(env, ctx)
  if (fresh || busy) return respond(env, user, busy)
  if (!run?.computed_at) {
    // First visit: nothing to show yet, so wait for the first picks.
    await computeRecommendations(env, user).catch((error) => console.warn('Recommendations failed', error))
    return respond(env, user, false)
  }
  // Show what we have now; new picks will be ready next time.
  ctx.waitUntil(computeRecommendations(env, user).catch((error) => console.warn('Recommendations failed', error)))
  return respond(env, user, true)
}

export async function refreshRecommendations(env: Env, user: SessionUser): Promise<RecommendationsResponse> {
  await enforceRateLimit(env, `recs:${user.id}`, 10, 60 * 60, 'Picks were refreshed a lot just now. Try again in a little while.')
  await computeRecommendations(env, user).catch((error) => console.warn('Recommendations failed', error))
  return respond(env, user, false)
}

export async function dismissRecommendation(env: Env, user: SessionUser, workId: string): Promise<void> {
  if (!WORK_ID.test(workId)) throw badRequest('That isn’t an Open Library work id.')
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO recommendation_dismissals (user_id, ol_work_id, created_at) VALUES (?, ?, ?)').bind(user.id, workId, Date.now()),
    env.DB.prepare('DELETE FROM recommendations WHERE user_id = ? AND ol_work_id = ?').bind(user.id, workId),
    env.DB.prepare('DELETE FROM new_releases WHERE user_id = ? AND ol_work_id = ?').bind(user.id, workId),
  ])
}
