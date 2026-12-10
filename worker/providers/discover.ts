/**
 * Open Library and (optionally) New York Times sources for recommendations. All of
 * it is public data, cached at the edge so repeated refreshes don't re-ask.
 */
import { cached } from '../lib/edgeCache'
import type { Candidate } from '../recommend/engine'
import { bookKey } from '../recommend/engine'
import { asArray, asRecord, getJson, type ProviderContext } from './http'
import { olId, workSubjects } from './openLibrary'
import { cleanText } from './normalise'

const BASE = 'https://openlibrary.org'
const SEARCH_FIELDS =
  'key,title,author_name,author_key,cover_i,cover_edition_key,first_publish_year,ratings_average,ratings_count,want_to_read_count,subject,language'
const HOUR = 60 * 60

function toCandidate(doc: unknown, trending: boolean): Candidate | null {
  const d = asRecord(doc)
  const workId = olId(d?.key, 'W')
  const title = cleanText(d?.title)
  if (!d || !workId || !title) return null
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  const strings = (v: unknown) => asArray(v).filter((x): x is string => typeof x === 'string')
  return {
    workId,
    title,
    authorNames: strings(d.author_name).slice(0, 4),
    authorKeys: strings(d.author_key).slice(0, 4),
    coverId: num(d.cover_i),
    coverEditionId: olId(d.cover_edition_key, 'M'),
    year: num(d.first_publish_year),
    ratingsAverage: num(d.ratings_average),
    ratingsCount: num(d.ratings_count) ?? 0,
    wantToRead: num(d.want_to_read_count) ?? 0,
    subjects: strings(d.subject).slice(0, 60),
    languages: strings(d.language).slice(0, 10),
    trending,
  }
}

export interface DiscoverQuery {
  q: string
  sort: 'rating' | 'want_to_read' | 'trending' | 'new' | 'editions'
  limit: number
  trending: boolean
}

/** One Open Library search, cached for six hours. Failures return [] (other queries still help). */
export async function searchCandidates(query: DiscoverQuery, ctx: ProviderContext): Promise<Candidate[]> {
  const params = new URLSearchParams({ q: query.q, sort: query.sort, limit: String(query.limit), fields: SEARCH_FIELDS })
  try {
    const docs = await cached(`discover/${encodeURIComponent(params.toString())}`, 6 * HOUR, async () => {
      const data = asRecord(await getJson(`${BASE}/search.json?${params}`, ctx, 9000))
      return asArray(data?.docs)
    })
    return docs.map((d) => toCandidate(d, query.trending)).filter((c): c is Candidate => !!c)
  } catch {
    return []
  }
}

/** What's popular on Open Library this week, for people without enough ratings yet. */
export async function weeklyTrending(ctx: ProviderContext): Promise<Candidate[]> {
  try {
    const works = await cached('discover/trending-weekly', 6 * HOUR, async () => {
      const data = asRecord(await getJson(`${BASE}/trending/weekly.json?limit=40`, ctx, 9000))
      return asArray(data?.works)
    })
    return works.map((w) => toCandidate(w, true)).filter((c): c is Candidate => !!c)
  } catch {
    return []
  }
}

/** A work's subjects, following Open Library's redirects for merged works. Null if unknown. */
export async function fetchWorkSubjects(workId: string, ctx: ProviderContext): Promise<string[] | null> {
  let work = asRecord(await getJson(`${BASE}/works/${workId}.json`, ctx))
  const redirect = olId(asRecord(work?.type)?.key === '/type/redirect' ? work?.location : null, 'W')
  if (redirect) work = asRecord(await getJson(`${BASE}/works/${redirect}.json`, ctx))
  return work ? workSubjects(work) : null
}

/**
 * Book keys (title + author surname) on this week's NYT bestseller lists. Needs a
 * free key from developer.nytimes.com; without one this source is simply skipped.
 */
export async function nytBestsellerKeys(apiKey: string | undefined, ctx: ProviderContext): Promise<Set<string>> {
  if (!apiKey) return new Set()
  try {
    // The cache key leaves the API key out on purpose.
    const books = await cached('discover/nyt-overview', 12 * HOUR, async () => {
      const data = asRecord(await getJson(`https://api.nytimes.com/svc/books/v3/lists/overview.json?api-key=${encodeURIComponent(apiKey)}`, ctx, 9000))
      const out: { title: string; author: string }[] = []
      for (const list of asArray(asRecord(data?.results)?.lists)) {
        for (const b of asArray(asRecord(list)?.books)) {
          const book = asRecord(b)
          const title = cleanText(book?.title)
          if (title) out.push({ title, author: cleanText(book?.author) ?? '' })
        }
      }
      return out
    })
    return new Set(books.map((b) => bookKey(b.title, b.author)))
  } catch {
    return new Set()
  }
}
