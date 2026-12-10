/**
 * "More like this" on a book's page: plain functions, no I/O, so they can be tested
 * directly. A book is related through its author, or through subjects it shares.
 */
import { bookKey, isJunkTitle, normaliseSubjects, PRIOR_RATING, PRIOR_WEIGHT, type Candidate } from './engine'

export interface RelatedSource {
  title: string
  authors: { key: string; name: string }[]
  /** Raw Open Library subjects of the book's work. */
  subjects: string[]
  series: string | null
}

export interface ShelfBook {
  id: string
  title: string
  authors: { key: string; name: string }[]
  subjects: string[]
  series: string | null
}

export interface RelatedMatch<T> {
  book: T
  reason: string
  score: number
}

/** Author keys as the engine uses them: Open Library ids, or names for hand-made authors. */
const authorKeys = (authors: { key: string; name: string }[]) => new Set(authors.flatMap((a) => [a.key, `name:${a.name.toLowerCase()}`]))

function sharedSubjects(source: string[], other: string[]): string[] {
  const theirs = new Set(other)
  return source.filter((s) => theirs.has(s))
}

const about = (shared: string[]) => `Also about ${shared.length === 1 ? shared[0] : `${shared[0]} and ${shared[1]}`}`

/** At most `per` books led by one author, best first, up to `limit`. */
function capped<T>(scored: (RelatedMatch<T> & { lead: string })[], per: number, limit: number): RelatedMatch<T>[] {
  scored.sort((a, b) => b.score - a.score)
  const counts = new Map<string, number>()
  const out: RelatedMatch<T>[] = []
  for (const { lead, ...m } of scored) {
    const n = counts.get(lead) ?? 0
    if (lead && n >= per) continue
    counts.set(lead, n + 1)
    out.push(m)
    if (out.length >= limit) break
  }
  return out
}

/**
 * Books the household has that are like this one: by the same author, or sharing at
 * least two subjects (one alone, like "england", says too little). Books in the same
 * series are left out: the series has its own row.
 */
export function relatedOnShelf(source: RelatedSource, books: readonly ShelfBook[], limit = 12): RelatedMatch<ShelfBook>[] {
  const mine = authorKeys(source.authors)
  const subjects = normaliseSubjects(source.subjects, 30)
  const series = source.series?.toLowerCase() ?? null
  const scored: (RelatedMatch<ShelfBook> & { lead: string })[] = []
  for (const book of books) {
    if (series && book.series?.toLowerCase() === series) continue
    const author = book.authors.find((a) => mine.has(a.key) || mine.has(`name:${a.name.toLowerCase()}`))
    const shared = sharedSubjects(subjects, normaliseSubjects(book.subjects, 30))
    if (!author && shared.length < 2) continue
    scored.push({
      book,
      reason: author ? `Also by ${author.name}` : about(shared),
      score: (author ? 3 : 0) + Math.min(4, shared.length),
      lead: book.authors[0]?.key ?? '',
    })
  }
  return capped(scored, 4, limit)
}

/**
 * Books on Open Library like this one, from searches by its author and its main
 * subjects. Leaves out what the household already has (by work, or by title and
 * author for other editions), the book itself, and box sets or study guides.
 */
export function relatedElsewhere(
  source: RelatedSource,
  candidates: readonly Candidate[],
  exclude: { workIds: Set<string>; bookKeys: Set<string> },
  limit = 12,
): RelatedMatch<Candidate>[] {
  const mine = authorKeys(source.authors)
  const subjects = normaliseSubjects(source.subjects, 30)
  const own = bookKey(source.title, source.authors[0]?.name)
  const seen = new Set<string>()
  const scored: (RelatedMatch<Candidate> & { lead: string })[] = []
  for (const c of candidates) {
    if (seen.has(c.workId) || exclude.workIds.has(c.workId)) continue
    seen.add(c.workId)
    const key = bookKey(c.title, c.authorNames[0])
    if (key === own || exclude.bookKeys.has(key) || !c.title || isJunkTitle(c.title)) continue
    const byAuthor = c.authorKeys.some((k) => mine.has(k)) || c.authorNames.some((n) => mine.has(`name:${n.toLowerCase()}`))
    const shared = sharedSubjects(subjects, normaliseSubjects(c.subjects, 40))
    if (!byAuthor && shared.length === 0) continue
    const bayes = (c.ratingsCount * (c.ratingsAverage ?? PRIOR_RATING) + PRIOR_WEIGHT * PRIOR_RATING) / (c.ratingsCount + PRIOR_WEIGHT)
    const name = c.authorNames.find((n) => mine.has(`name:${n.toLowerCase()}`)) ?? source.authors[0]?.name ?? c.authorNames[0]
    scored.push({
      book: c,
      reason: byAuthor ? `Also by ${name}` : about(shared),
      score: (byAuthor ? 2 : 0) + 0.6 * Math.min(4, shared.length) + (bayes - PRIOR_RATING) + (c.coverId ? 0 : -0.5),
      lead: c.authorKeys[0] ?? c.authorNames[0]?.toLowerCase() ?? '',
    })
  }
  return capped(scored, 3, limit)
}
