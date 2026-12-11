import type { EditionCandidate, WorkDetail, WorkSearchResult } from '../../shared/api'
import { parseIsbn } from '../../shared/isbn'
import { asArray, asRecord, getJson, type ProviderContext } from './http'
import {
  cleanDescription,
  cleanPageCount,
  cleanText,
  normaliseLanguage,
  type NormalisedAuthor,
  type NormalisedEdition,
} from './normalise'

const BASE = 'https://openlibrary.org'

/** "/books/OL7353617M" or "OL7353617M" to "OL7353617M". */
export function olId(key: unknown, kind: 'M' | 'W' | 'A'): string | null {
  if (typeof key !== 'string') return null
  const match = key.match(new RegExp(`(OL\\d+${kind})$`))
  return match ? match[1] : null
}

export function isOlEditionId(value: string): boolean {
  return /^OL\d+M$/.test(value)
}

export function isOlWorkId(value: string): boolean {
  return /^OL\d+W$/.test(value)
}

/** Cover-ID URLs aren't subject to the per-ISBN cover rate limit. -1 means none. */
export function coverUrlFromId(id: unknown, size: 'M' | 'L' = 'L'): string | null {
  return typeof id === 'number' && id > 0 ? `https://covers.openlibrary.org/b/id/${id}-${size}.jpg` : null
}

function firstValidIsbn(values: unknown, length: 10 | 13): string | null {
  for (const raw of asArray(values)) {
    if (typeof raw !== 'string') continue
    const parsed = parseIsbn(raw)
    if (parsed.ok) return length === 13 ? parsed.isbn13 : parsed.isbn10
  }
  return null
}

/** Turns an Open Library edition record (plus its work and author names, if
 *  fetched) into Folio's shape. Exported for tests. */
export function normaliseOpenLibraryEdition(
  edition: Record<string, unknown>,
  work: Record<string, unknown> | null,
  authorNames: Map<string, string>,
): NormalisedEdition | null {
  const title = cleanText(edition.title)
  const editionId = olId(edition.key, 'M')
  if (!title || !editionId) return null

  const workKey = asRecord(asArray(edition.works)[0])?.key
  const editionAuthorKeys = asArray(edition.authors).map((a) => olId(asRecord(a)?.key, 'A'))
  // Many editions only list authors on the work: [{ author: { key } }].
  const workAuthorKeys = asArray(work?.authors).map((a) => olId(asRecord(asRecord(a)?.author)?.key, 'A'))
  const authorKeys = (editionAuthorKeys.some(Boolean) ? editionAuthorKeys : workAuthorKeys).filter((k): k is string => !!k)
  const authors: NormalisedAuthor[] = authorKeys
    .map((key) => ({ name: authorNames.get(key) ?? '', openLibraryId: key }))
    .filter((a) => a.name)

  const isbn13 = firstValidIsbn(edition.isbn_13, 13) ?? firstValidIsbn(edition.isbn_10, 13)
  const isbn10 = firstValidIsbn(edition.isbn_10, 10) ?? firstValidIsbn(edition.isbn_13, 10)

  return {
    source: 'openlibrary',
    isbn13,
    isbn10,
    title,
    subtitle: cleanText(edition.subtitle),
    authors,
    publisher: cleanText(asArray(edition.publishers)[0]),
    publishedDate: cleanText(edition.publish_date, 40),
    pageCount: cleanPageCount(edition.number_of_pages),
    // The edition's own description first; the work's describes the story in general.
    description: cleanDescription(edition.description) ?? cleanDescription(work?.description),
    language: normaliseLanguage(asRecord(asArray(edition.languages)[0])?.key),
    editionName: cleanText(edition.edition_name, 120),
    physicalFormat: cleanText(edition.physical_format, 60),
    coverUrl: coverUrlFromId(asArray(edition.covers)[0]),
    openLibraryEditionId: editionId,
    openLibraryWorkId: olId(workKey, 'W'),
    workTitle: cleanText(work?.title),
    googleVolumeId: null,
    subjects: work ? workSubjects(work) : undefined,
  }
}

/** A work's subjects, cleaned and capped. */
export function workSubjects(work: Record<string, unknown>): string[] {
  return asArray(work.subjects)
    .map((s) => cleanText(s, 120))
    .filter((s): s is string => !!s)
    .slice(0, 40)
}

async function fetchAuthorNames(keys: string[], ctx: ProviderContext): Promise<Map<string, string>> {
  const names = new Map<string, string>()
  await Promise.all(
    keys.slice(0, 6).map(async (key) => {
      const author = asRecord(await getJson(`${BASE}/authors/${key}.json`, ctx).catch(() => null))
      const name = cleanText(author?.name ?? author?.personal_name, 200)
      if (name) names.set(key, name)
    }),
  )
  return names
}

/** Completes a raw edition record with its work and author names. */
async function completeEdition(edition: Record<string, unknown>, ctx: ProviderContext): Promise<NormalisedEdition | null> {
  const workId = olId(asRecord(asArray(edition.works)[0])?.key, 'W')
  const work = workId ? asRecord(await getJson(`${BASE}/works/${workId}.json`, ctx).catch(() => null)) : null

  const keys = new Set<string>()
  for (const a of asArray(edition.authors)) {
    const key = olId(asRecord(a)?.key, 'A')
    if (key) keys.add(key)
  }
  if (keys.size === 0) {
    for (const a of asArray(work?.authors)) {
      const key = olId(asRecord(asRecord(a)?.author)?.key, 'A')
      if (key) keys.add(key)
    }
  }
  return normaliseOpenLibraryEdition(edition, work, await fetchAuthorNames([...keys], ctx))
}

export async function lookupOpenLibraryIsbn(isbn13: string, ctx: ProviderContext): Promise<NormalisedEdition | null> {
  // /isbn/ redirects to the edition record (/books/OL…M.json).
  const edition = asRecord(await getJson(`${BASE}/isbn/${isbn13}.json`, ctx))
  return edition ? completeEdition(edition, ctx) : null
}

export async function getOpenLibraryEdition(editionId: string, ctx: ProviderContext): Promise<NormalisedEdition | null> {
  const edition = asRecord(await getJson(`${BASE}/books/${editionId}.json`, ctx))
  return edition ? completeEdition(edition, ctx) : null
}

export type SearchField = 'any' | 'title' | 'author'

export async function searchOpenLibraryWorks(query: string, field: SearchField, ctx: ProviderContext): Promise<WorkSearchResult[]> {
  const params = new URLSearchParams({
    [field === 'any' ? 'q' : field]: query,
    fields: 'key,title,author_name,first_publish_year,cover_i,edition_count',
    limit: '24',
  })
  const data = asRecord(await getJson(`${BASE}/search.json?${params}`, ctx, 8000))
  return asArray(data?.docs).flatMap((raw): WorkSearchResult[] => {
    const doc = asRecord(raw)
    const id = olId(doc?.key, 'W')
    const title = cleanText(doc?.title)
    if (!doc || !id || !title) return []
    const authors = asArray(doc.author_name).filter((a): a is string => typeof a === 'string')
    return [
      {
        openLibraryWorkId: id,
        title,
        authors: authors.length ? authors.slice(0, 3).join(', ') : null,
        firstPublishYear: typeof doc.first_publish_year === 'number' ? doc.first_publish_year : null,
        coverUrl: coverUrlFromId(doc.cover_i, 'M'),
        editionCount: typeof doc.edition_count === 'number' ? doc.edition_count : 0,
      },
    ]
  })
}

export function editionCandidate(raw: unknown): EditionCandidate | null {
  const e = asRecord(raw)
  const id = olId(e?.key, 'M')
  const title = cleanText(e?.title)
  if (!e || !id || !title) return null
  return {
    openLibraryEditionId: id,
    title,
    subtitle: cleanText(e.subtitle),
    publisher: cleanText(asArray(e.publishers)[0]),
    publishedDate: cleanText(e.publish_date, 40),
    pageCount: cleanPageCount(e.number_of_pages),
    isbn13: firstValidIsbn(e.isbn_13, 13) ?? firstValidIsbn(e.isbn_10, 13),
    physicalFormat: cleanText(e.physical_format, 60),
    editionName: cleanText(e.edition_name, 120),
    language: normaliseLanguage(asRecord(asArray(e.languages)[0])?.key),
    coverUrl: coverUrlFromId(asArray(e.covers)[0], 'M'),
  }
}

export async function listOpenLibraryWorkEditions(workId: string, ctx: ProviderContext): Promise<EditionCandidate[] | null> {
  const data = asRecord(await getJson(`${BASE}/works/${workId}/editions.json?limit=100`, ctx, 8000))
  if (!data) return null
  const candidates = asArray(data.entries)
    .map(editionCandidate)
    .filter((c): c is EditionCandidate => c !== null)
  return rankEditions(candidates)
}

/** English editions with an ISBN and a cover first: they're the ones people here are
 *  likely holding. Editions with no language recorded come after English ones. */
export function rankEditions(candidates: EditionCandidate[]): EditionCandidate[] {
  const score = (c: EditionCandidate) => (c.language === 'en' ? 8 : c.language === null ? 4 : 0) + (c.isbn13 ? 2 : 0) + (c.coverUrl ? 1 : 0)
  return [...candidates].sort((a, b) => score(b) - score(a))
}

/** A work's own details: what the book is, whichever edition. */
export async function getOpenLibraryWork(workId: string, ctx: ProviderContext): Promise<Omit<WorkDetail, 'owned' | 'onMyWishlist'> | null> {
  return (await getOpenLibraryWorkWithAuthors(workId, ctx))?.work ?? null
}

/** A work, with its authors' Open Library ids (to link a book to its author pages). */
export async function getOpenLibraryWorkWithAuthors(
  workId: string,
  ctx: ProviderContext,
): Promise<{ work: Omit<WorkDetail, 'owned' | 'onMyWishlist'>; authors: NormalisedAuthor[] } | null> {
  // The search index's first publication year is the earliest across all editions,
  // and more reliable than the work record's own (often a later printing's) date.
  const [work, search] = await Promise.all([
    getJson(`${BASE}/works/${workId}.json`, ctx, 8000).then(asRecord),
    getJson(`${BASE}/search.json?q=${encodeURIComponent(`key:/works/${workId}`)}&fields=key,first_publish_year&limit=1`, ctx, 8000)
      .then((d) => asRecord(asArray(asRecord(d)?.docs)[0]))
      .catch(() => null),
  ])
  const title = cleanText(work?.title)
  if (!work || !title) return null
  const keys = asArray(work.authors)
    .map((a) => olId(asRecord(asRecord(a)?.author)?.key, 'A'))
    .filter((k): k is string => !!k)
  const names = await fetchAuthorNames(keys.slice(0, 3), ctx)
  const linked = keys.filter((k) => names.has(k)).map((k) => ({ name: names.get(k)!, openLibraryId: k }))
  const authors = linked.map((a) => a.name)
  const year = /\b(\d{4})\b/.exec(typeof work.first_publish_date === 'string' ? work.first_publish_date : '')?.[1]
  return {
    authors: linked,
    work: {
      openLibraryWorkId: workId,
      title,
      authors: authors.length ? authors.join(', ') : null,
      description: cleanDescription(work.description),
      firstPublishYear: typeof search?.first_publish_year === 'number' ? search.first_publish_year : year ? Number(year) : null,
      coverUrl: coverUrlFromId(asArray(work.covers).find((c) => typeof c === 'number' && c > 0), 'L'),
      subjects: workSubjects(work).slice(0, 8),
    },
  }
}

/** The edition to stand for a work, e.g. on a wishlist: English (or unknown
 *  language) with an ISBN and a cover if possible, else the best there is. */
export function typicalEdition(candidates: EditionCandidate[]): EditionCandidate | null {
  return rankEditions(candidates)[0] ?? null
}
