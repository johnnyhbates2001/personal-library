/**
 * Imports books from a Goodreads or StoryGraph export, a few at a time (the app
 * parses the file and sends batches of MAX_IMPORT_BATCH).
 *
 * Each book is matched to an edition: one Folio already knows, else Open Library by
 * ISBN (one search for the whole batch), else Open Library by title and author, else
 * a hand-made edition from the export's own details. So a batch costs at most
 * 1 + 20 requests to Open Library, well inside a Worker's subrequest limit.
 *
 * Then: read and currently-reading books join your reading history (never
 * overwriting what Folio already has), to-read books go on your wishlist, and books
 * marked as owned can go on the shelf as yours.
 */
import type { ImportBook, ImportResult } from '../../shared/importCsv'
import { parseIsbn } from '../../shared/isbn'
import type { Env } from '../env'
import type { SessionUser } from '../db/users'
import { saveEdition, type NewEditionInput } from '../db/editions'
import { enforceRateLimit } from '../lib/rateLimit'
import { newId } from '../lib/ids'
import { asArray, asRecord, getJson, type ProviderContext } from '../providers/http'
import { cleanText } from '../providers/normalise'
import { coverUrlFromId, olId } from '../providers/openLibrary'
import { providerContext } from './catalog'

const SEARCH = 'https://openlibrary.org/search.json'
const FIELDS = [
  'key',
  'title',
  'author_name',
  'author_key',
  'cover_i',
  'subject',
  'first_publish_year',
  'editions',
  'editions.key',
  'editions.title',
  'editions.isbn',
  'editions.cover_i',
  'editions.publisher',
  'editions.language',
].join(',')

interface Match {
  editionId: string
  match: 'isbn' | 'search' | 'manual'
}

/** "The Hobbit, or There and Back Again" and "the hobbit" compare equal enough. */
const squash = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '')

function titlesAgree(a: string, b: string): boolean {
  const [x, y] = [squash(a), squash(b)]
  if (!x || !y) return false
  const n = Math.min(x.length, y.length, 16)
  return x.slice(0, n) === y.slice(0, n)
}

/** An Open Library search result (a work, with its best-matching edition) as an edition to store. */
function editionFromDoc(doc: Record<string, unknown>, book: ImportBook): NewEditionInput | null {
  const edition = asRecord(asArray(asRecord(doc.editions)?.docs)[0])
  const editionId = olId(edition?.key, 'M')
  const title = cleanText(edition?.title) ?? cleanText(doc.title)
  if (!editionId || !title) return null
  let isbn13: string | null = null
  let isbn10: string | null = null
  for (const raw of asArray(edition?.isbn)) {
    const parsed = typeof raw === 'string' ? parseIsbn(raw) : null
    if (!parsed?.ok) continue
    // Prefer the ISBN from the export, when this edition has it.
    if (!isbn13 || parsed.isbn13 === book.isbn13) {
      isbn13 = parsed.isbn13
      isbn10 = parsed.isbn10
    }
  }
  const names = asArray(doc.author_name).map((n) => cleanText(n, 200))
  const keys = asArray(doc.author_key)
  const authors = names
    .map((name, i) => (name ? { name, openLibraryId: olId(keys[i], 'A') } : null))
    .filter((a): a is { name: string; openLibraryId: string | null } => !!a)
    .slice(0, 6)
  const language = asArray(edition?.language)[0]
  return {
    source: 'openlibrary',
    isbn13,
    isbn10,
    title,
    subtitle: null,
    authors,
    publisher: cleanText(asArray(edition?.publisher)[0], 300) ?? book.publisher,
    publishedDate: book.year ? String(book.year) : typeof doc.first_publish_year === 'number' ? String(doc.first_publish_year) : null,
    pageCount: book.pageCount,
    description: null,
    language: language === 'eng' ? 'en' : language === 'pol' ? 'pl' : null,
    editionName: null,
    physicalFormat: null,
    coverUrl: coverUrlFromId(edition?.cover_i) ?? coverUrlFromId(doc.cover_i),
    openLibraryEditionId: editionId,
    openLibraryWorkId: olId(doc.key, 'W'),
    workTitle: cleanText(doc.title),
    googleVolumeId: null,
    series: book.series,
    seriesNumber: book.seriesNumber,
    subjects: asArray(doc.subject)
      .map((s) => cleanText(s, 120))
      .filter((s): s is string => !!s)
      .slice(0, 40),
  }
}

/** Open Library sometimes has stub works for an ISBN: prefer the fullest record. */
const docScore = (doc: Record<string, unknown>) =>
  (asArray(doc.author_key).length ? 4 : 0) + (doc.cover_i ? 2 : 0) + (asArray(doc.subject).length ? 1 : 0)

async function searchByIsbn(books: { book: ImportBook; index: number }[], ctx: ProviderContext) {
  const found = new Map<number, NewEditionInput>()
  if (!books.length) return found
  const isbns = [...new Set(books.map((b) => b.book.isbn13!))]
  const url = `${SEARCH}?q=${encodeURIComponent(`isbn:(${isbns.join(' OR ')})`)}&fields=${FIELDS}&limit=${isbns.length * 2}`
  const docs = asArray(asRecord(await getJson(url, ctx, 10_000))?.docs)
    .map(asRecord)
    .filter((d): d is Record<string, unknown> => !!d)
    .sort((a, b) => docScore(b) - docScore(a))
  for (const { book, index } of books) {
    const doc = docs.find((d) =>
      asArray(asRecord(asArray(asRecord(d.editions)?.docs)[0])?.isbn).some((raw) => {
        const parsed = typeof raw === 'string' ? parseIsbn(raw) : null
        return parsed?.ok && parsed.isbn13 === book.isbn13
      }),
    )
    const edition = doc && editionFromDoc(doc, book)
    if (edition) found.set(index, edition)
  }
  return found
}

async function searchByTitle(book: ImportBook, ctx: ProviderContext): Promise<NewEditionInput | null> {
  const params = new URLSearchParams({ title: book.title, limit: '1', fields: FIELDS })
  const author = book.authors?.split(',')[0]?.trim()
  if (author) params.set('author', author)
  const doc = asRecord(asArray(asRecord(await getJson(`${SEARCH}?${params}`, ctx, 8000))?.docs)[0])
  if (!doc || !titlesAgree(String(doc.title ?? ''), book.title)) return null
  return editionFromDoc(doc, book)
}

/** Open Library doesn't know it: keep the export's own details, once. */
async function manualEdition(env: Env, user: SessionUser, book: ImportBook): Promise<string> {
  if (!book.isbn13) {
    const existing = await env.DB.prepare(
      `SELECT id FROM editions WHERE source = 'manual' AND isbn_13 IS NULL AND lower(title) = lower(?1)
         AND IFNULL(lower(authors_text), '') = IFNULL(lower(?2), '') LIMIT 1`,
    )
      .bind(book.title, book.authors)
      .first<{ id: string }>()
    if (existing) return existing.id
  }
  const parsed = book.isbn13 ? parseIsbn(book.isbn13) : null
  return saveEdition(env.DB, {
    source: 'manual',
    createdByUserId: user.id,
    isbn13: parsed?.ok ? parsed.isbn13 : null,
    isbn10: parsed?.ok ? parsed.isbn10 : null,
    title: book.title,
    subtitle: null,
    authors: (book.authors ?? '')
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean)
      .map((name) => ({ name, openLibraryId: null })),
    publisher: book.publisher,
    publishedDate: book.year ? String(book.year) : null,
    pageCount: book.pageCount,
    description: null,
    language: null,
    editionName: null,
    physicalFormat: null,
    coverUrl: null,
    openLibraryEditionId: null,
    openLibraryWorkId: null,
    workTitle: null,
    googleVolumeId: null,
    series: book.series,
    seriesNumber: book.seriesNumber,
  })
}

async function matchBooks(env: Env, user: SessionUser, books: ImportBook[]): Promise<(Match | null)[]> {
  const ctx = providerContext(env)
  const matches: (Match | null)[] = books.map(() => null)

  // 1. Editions Folio already has.
  const isbns = [...new Set(books.map((b) => b.isbn13).filter((i): i is string => !!i))]
  if (isbns.length) {
    const { results } = await env.DB.prepare(`SELECT id, isbn_13 FROM editions WHERE isbn_13 IN (${isbns.map(() => '?').join(',')})`)
      .bind(...isbns)
      .all<{ id: string; isbn_13: string }>()
    const known = new Map(results.map((r) => [r.isbn_13, r.id]))
    books.forEach((b, i) => {
      const id = b.isbn13 && known.get(b.isbn13)
      if (id) matches[i] = { editionId: id, match: 'isbn' }
    })
  }

  // 2. Open Library, by ISBN. If it can't be reached, those books fail (and can be
  //    tried again) rather than being stored without their details.
  const failed = new Set<number>()
  const byIsbn = books.map((book, index) => ({ book, index })).filter(({ book, index }) => book.isbn13 && !matches[index])
  try {
    for (const [index, edition] of await searchByIsbn(byIsbn, ctx)) {
      matches[index] = { editionId: await saveEdition(env.DB, edition), match: 'isbn' }
    }
  } catch {
    for (const { index } of byIsbn) failed.add(index)
  }

  // 3. Open Library, by title and author; 4. the export's own details.
  for (const [index, book] of books.entries()) {
    if (matches[index] || failed.has(index)) continue
    try {
      const edition = await searchByTitle(book, ctx)
      matches[index] = edition
        ? { editionId: await saveEdition(env.DB, edition), match: 'search' }
        : { editionId: await manualEdition(env, user, book), match: 'manual' }
    } catch {
      failed.add(index)
    }
  }
  return matches
}

/** Earlier reads a Read Count can add to one book. */
const MAX_EARLIER_READS = 20

/** Noon UTC on the day, so it lands on the same date in any time zone nearby. */
const dayToMs = (day: string | null) => (day ? Date.parse(`${day}T12:00:00Z`) : null)

export async function importBooks(env: Env, user: SessionUser, books: ImportBook[], addOwned: boolean): Promise<ImportResult[]> {
  await enforceRateLimit(env, `import:${user.id}`, 200, 60 * 60, 'That’s a lot of importing in one go. Give it a few minutes, then carry on.')
  const matches = await matchBooks(env, user, books)
  const ids = [...new Set(matches.filter((m): m is Match => !!m).map((m) => m.editionId))]
  const marks = ids.map(() => '?').join(',')

  const states = new Map<string, { status: string; rating: number | null; finished_at: number | null }>()
  const shelved = new Set<string>()
  const wished = new Set<string>()
  // Books you already have earlier reads of: a Read Count doesn't add more.
  const reread = new Set<string>()
  if (ids.length) {
    const [s, l, w, p] = await env.DB.batch([
      env.DB.prepare(`SELECT edition_id, status, rating, finished_at FROM reading_states WHERE user_id = ? AND edition_id IN (${marks})`).bind(user.id, ...ids),
      env.DB.prepare(`SELECT DISTINCT edition_id FROM library_items WHERE household_id = ? AND edition_id IN (${marks})`).bind(user.householdId, ...ids),
      env.DB.prepare(`SELECT edition_id FROM wishlist_items WHERE user_id = ? AND edition_id IN (${marks})`).bind(user.id, ...ids),
      env.DB.prepare(`SELECT DISTINCT edition_id FROM past_reads WHERE user_id = ? AND edition_id IN (${marks})`).bind(user.id, ...ids),
    ])
    for (const r of s!.results as { edition_id: string; status: string; rating: number | null; finished_at: number | null }[]) states.set(r.edition_id, r)
    for (const r of l!.results as { edition_id: string }[]) shelved.add(r.edition_id)
    for (const r of w!.results as { edition_id: string }[]) wished.add(r.edition_id)
    for (const r of p!.results as { edition_id: string }[]) reread.add(r.edition_id)
  }

  const now = Date.now()
  const statements: D1PreparedStatement[] = []
  const seen = new Set<string>()
  const results = books.map((book, index): ImportResult => {
    const m = matches[index]
    if (!m) return { outcome: 'failed', title: book.title, editionId: null, match: null, shelved: false }
    const result: ImportResult = { outcome: 'unchanged', title: book.title, editionId: m.editionId, match: m.match, shelved: false }
    // The same book twice in one export: the first row wins.
    if (seen.has(m.editionId)) return result
    seen.add(m.editionId)
    const state = states.get(m.editionId)
    // Fill in the series from the export if Folio doesn't know one yet.
    if (book.series) {
      statements.push(
        env.DB.prepare(
          `UPDATE editions SET series_name = ?, series_number = ? WHERE id = ? AND series_name IS NULL
             AND NOT EXISTS (SELECT 1 FROM works w WHERE w.id = editions.work_id AND w.series_name IS NOT NULL)`,
        ).bind(book.series, book.seriesNumber, m.editionId),
      )
    }

    if (book.status !== 'to-read') {
      const finishedAt = book.status === 'read' || book.status === 'did_not_finish' ? dayToMs(book.finishedAt) : null
      if (!state) {
        statements.push(
          env.DB.prepare('INSERT INTO reading_states (user_id, edition_id, status, finished_at, rating, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(
            user.id,
            m.editionId,
            book.status,
            finishedAt,
            book.rating,
            now,
          ),
        )
        result.outcome = 'added'
      } else {
        // What's in Folio wins; the import only fills gaps.
        const status = state.status === 'unread' ? book.status : state.status
        const finished = state.finished_at ?? (status === 'read' || status === 'did_not_finish' ? finishedAt : null)
        const rating = state.rating ?? book.rating
        if (status !== state.status || finished !== state.finished_at || rating !== state.rating) {
          statements.push(
            env.DB.prepare('UPDATE reading_states SET status = ?, finished_at = ?, rating = ?, updated_at = ? WHERE user_id = ? AND edition_id = ?').bind(
              status,
              finished,
              rating,
              now,
              user.id,
              m.editionId,
            ),
          )
          result.outcome = 'updated'
        }
      }
      // Read it more than once ("Read Count" 3): the earlier reads, without dates,
      // so the book page says "Read 3 times". Only when Folio has none yet.
      const earlier = Math.min((book.readCount ?? 0) - 1, MAX_EARLIER_READS)
      if (book.status === 'read' && (state?.status ?? 'read') === 'read' && earlier > 0 && !reread.has(m.editionId)) {
        for (let n = 0; n < earlier; n++) {
          statements.push(
            env.DB.prepare('INSERT INTO past_reads (id, user_id, edition_id, started_at, finished_at, rating, created_at) VALUES (?, ?, ?, NULL, NULL, NULL, ?)').bind(
              newId(),
              user.id,
              m.editionId,
              now,
            ),
          )
        }
        if (result.outcome === 'unchanged') result.outcome = 'updated'
      }
    }

    const shelve = addOwned && book.owned && !shelved.has(m.editionId)
    if (shelve) {
      statements.push(
        env.DB.prepare(
          'INSERT INTO library_items (id, household_id, edition_id, owner_user_id, added_by_user_id, added_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        ).bind(newId(), user.householdId, m.editionId, user.id, user.id, now, now),
        env.DB.prepare('DELETE FROM wishlist_items WHERE user_id = ? AND edition_id = ?').bind(user.id, m.editionId),
      )
      result.shelved = true
      if (result.outcome === 'unchanged') result.outcome = 'added'
    } else if (book.status === 'to-read' && !shelved.has(m.editionId) && !state && !wished.has(m.editionId)) {
      statements.push(env.DB.prepare('INSERT INTO wishlist_items (id, user_id, edition_id, added_at) VALUES (?, ?, ?, ?)').bind(newId(), user.id, m.editionId, now))
      result.outcome = 'wishlisted'
    }
    return result
  })

  if (statements.length) await env.DB.batch(statements)
  return results
}
