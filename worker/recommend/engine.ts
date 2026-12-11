/**
 * The recommendation engine: plain functions, no I/O, so it can be tested directly.
 *
 * 1. buildTaste() turns one person's books (ratings, statuses, lists) into weighted
 *    subjects and authors.
 * 2. scoreCandidates() ranks books found on Open Library against that taste, with a
 *    nudge for quality, popularity and trends, and explains each pick.
 */

// ─── Subjects ────────────────────────────────────────────────────────────────────

/** Subjects too broad or administrative to say anything about taste. */
const NOISE = new Set([
  'fiction', 'nonfiction', 'non-fiction', 'general', 'literature', 'novel', 'novels', 'roman', 'romans',
  'accessible book', 'protected daisy', 'in library', 'lending library', 'large type books', 'large print books',
  'new york times bestseller', 'new york times reviewed', 'bestseller', 'bestsellers', 'open library staff picks',
  'english literature', 'american literature', 'english fiction', 'american fiction', 'fiction in english',
  'british and irish fiction (fictional works by one author)', 'popular print disabled books',
  'internet archive wishlist', 'long now manual for civilization', 'textbooks', 'translations into english',
  'english language', 'audiobooks', 'ebooks', 'electronic books', 'reading level-grade 7', 'reading level-grade 8',
  'reading level-grade 9', 'reading level-grade 10', 'reading level-grade 11', 'reading level-grade 12',
  'fiction, general', 'juvenile literature', 'children\'s fiction', 'young adult works', 'adult', 'adults',
  'man-woman relationships', 'history and criticism', 'criticism and interpretation', 'biography',
  // The same words in other languages, from editions catalogued abroad.
  'ficción', 'ficcion', 'fiktion', 'fiction anglaise', 'novela', 'narrativa', 'powieść', 'literatura', 'littérature', 'epic',
])

/**
 * Reduces an Open Library subject to a comparable key: "Fiction, fantasy, epic" →
 * "fantasy"; "SELF-HELP / Personal Growth / General." → "personal growth";
 * "Fantasy fiction" → "fantasy". Returns null for noise.
 */
export function normaliseSubject(raw: string): string | null {
  let s = raw.toLowerCase().normalize('NFKC').trim().replace(/\.+$/, '')
  if (!s || s.includes(':') || s.includes('=') || /\d{3,}/.test(s)) return null // tags like nyt:…=2014-03-23
  if (s.includes(' / ')) {
    // BISAC-style paths: keep the most specific part that isn't "general".
    const parts = s.split(' / ').map((p) => p.trim()).filter((p) => p && p !== 'general')
    s = parts[parts.length - 1] ?? ''
  }
  s = s.replace(/^fiction,\s*/, '').replace(/,\s*general$/, '')
  s = s.split(/\s*,\s*/)[0] ?? ''
  if (s.endsWith(' fiction') && s !== 'science fiction') s = s.slice(0, -' fiction'.length)
  s = s.replace(/\s+/g, ' ').trim()
  if (s.length < 3 || s.length > 40 || NOISE.has(s)) return null
  return s
}

export function normaliseSubjects(raw: readonly string[], cap = 30): string[] {
  const out = new Set<string>()
  for (const r of raw) {
    const s = normaliseSubject(r)
    if (s) out.add(s)
    if (out.size >= cap) break
  }
  return [...out]
}

/** Open Library's "nyt:<list>=<date>" tags: the most recent bestseller-list date. */
export function latestNytDate(raw: readonly string[]): Date | null {
  let latest: Date | null = null
  for (const r of raw) {
    const m = /^nyt:[^=]+=(\d{4}-\d{2}-\d{2})$/i.exec(r.trim())
    if (!m) continue
    const d = new Date(`${m[1]}T00:00:00Z`)
    if (!Number.isNaN(d.getTime()) && (!latest || d > latest)) latest = d
  }
  return latest
}

/** Title + first author's surname, for spotting the same book across sources. */
export function bookKey(title: string, authors: string | null | undefined): string {
  const t = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[:([]/)[0]!
    .replace(/^(the|a|an)\s+/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  const firstAuthor = (authors ?? '').split(/,|&| and /)[0]!.trim().toLowerCase()
  const surname = firstAuthor.split(/\s+/).pop()?.replace(/[^a-z]/g, '') ?? ''
  return `${t}|${surname}`
}

// ─── Taste ───────────────────────────────────────────────────────────────────────

export interface TasteBook {
  title: string
  authors: { key: string; name: string }[]
  /** Raw Open Library subjects of the book's work (may be empty). */
  subjects: string[]
  rating: number | null
  status: 'unread' | 'reading' | 'read' | 'paused' | 'did_not_finish' | null
  onWishlist: boolean
  inUpNext: boolean
  ownedByMe: boolean
}

/** How much a book says about what someone likes: negative for books they disliked. */
export function bookWeight(book: TasteBook): number {
  if (book.rating !== null) return ({ 5: 3, 4: 2, 3: 0.5, 2: -1.5, 1: -3 } as Record<number, number>)[book.rating] ?? 0
  if (book.status === 'read' || book.status === 'reading') return 1
  // Giving up on a book is a soft "not for me"; a paused one is still a mild yes.
  if (book.status === 'did_not_finish') return -1
  if (book.status === 'paused') return 0.5
  if (book.onWishlist) return 1
  if (book.inUpNext) return 0.75
  if (book.ownedByMe) return 0.4
  return 0
}

interface Affinity {
  score: number
  /** The book that contributed most, to explain picks ("like The Hobbit"). */
  bestTitle: string
  bestWeight: number
  label: string
}

export interface Taste {
  subjects: Map<string, Affinity>
  authors: Map<string, Affinity>
  /** Personal picks need at least one book that says something positive. */
  personalised: boolean
}

function addAffinity(map: Map<string, Affinity>, key: string, label: string, amount: number, title: string, weight: number) {
  const current = map.get(key) ?? { score: 0, bestTitle: title, bestWeight: -Infinity, label }
  current.score += amount
  if (weight > current.bestWeight) {
    current.bestWeight = weight
    current.bestTitle = title
  }
  map.set(key, current)
}

export function buildTaste(books: readonly TasteBook[]): Taste {
  const subjects = new Map<string, Affinity>()
  const authors = new Map<string, Affinity>()
  let positive = 0
  for (const book of books) {
    const w = bookWeight(book)
    if (w === 0) continue
    if (w > 0) positive++
    const subs = normaliseSubjects(book.subjects, 20)
    // A book with fifty subjects shouldn't count fifty times more than one with two.
    const share = subs.length ? w / Math.sqrt(subs.length) : 0
    for (const s of subs) addAffinity(subjects, s, s, share, book.title, w)
    for (const a of book.authors) addAffinity(authors, a.key, a.name, w, book.title, w)
  }
  return { subjects, authors, personalised: positive > 0 && (subjects.size > 0 || authors.size > 0) }
}

/**
 * The subjects to search, strongest first, but with at most two coming from the
 * same favourite book, so one book with many subjects doesn't crowd out the rest.
 */
export function searchSubjects(taste: Taste, n: number): string[] {
  const perBook = new Map<string, number>()
  const out: string[] = []
  for (const [subject, a] of topEntries(taste.subjects, 60)) {
    const used = perBook.get(a.bestTitle) ?? 0
    if (used >= 2) continue
    perBook.set(a.bestTitle, used + 1)
    out.push(subject)
    if (out.length >= n) break
  }
  return out
}

export function topEntries(map: Map<string, Affinity>, n: number): [string, Affinity][] {
  return [...map.entries()].filter(([, a]) => a.score > 0).sort((a, b) => b[1].score - a[1].score).slice(0, n)
}

// ─── Candidates and scoring ──────────────────────────────────────────────────────

export interface Candidate {
  workId: string
  title: string
  authorNames: string[]
  authorKeys: string[]
  coverId: number | null
  coverEditionId: string | null
  year: number | null
  ratingsAverage: number | null
  ratingsCount: number
  wantToRead: number
  subjects: string[]
  /** MARC codes of the languages it's published in, when Open Library knows. */
  languages?: string[]
  /** Found through a trending or recently-popular query. */
  trending: boolean
}

export interface Pick {
  workId: string
  editionId: string | null
  title: string
  authors: string | null
  coverUrl: string | null
  year: number | null
  reason: string
  badge: 'trending' | 'bestseller' | null
  score: number
}

export interface ScoreOptions {
  /** Work ids and book keys to leave out (owned, wishlisted, dismissed, rated). */
  excludeWorkIds: Set<string>
  excludeBookKeys: Set<string>
  /** Book keys on the current NYT lists (when that optional source is on). */
  nytBookKeys?: Set<string>
  /** Leave out books whose title isn't in Latin script (they read in English, Polish…). */
  latinOnly?: boolean
  now?: Date
  limit?: number
}

const JUNK_TITLE = /\b(box(ed)? set|books? (collection )?set|\d+ books?\b|collection set|summary (of|and analysis)|study guide|workbook|sparknotes|cliffs ?notes|analysis of|coloring book|colouring book|trivia|quiz book)\b/i
/** Box sets, study guides and the like: never worth suggesting. */
export const isJunkTitle = (title: string) => JUNK_TITLE.test(title)

export const PRIOR_RATING = 3.7
export const PRIOR_WEIGHT = 15

function mostlyLatin(text: string): boolean {
  const letters = text.match(/\p{L}/gu) ?? []
  const latin = text.match(/\p{Script=Latin}/gu) ?? []
  return letters.length === 0 || latin.length / letters.length >= 0.5
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const lovedOrLiked = (weight: number) => (weight >= 3 ? 'loved' : weight >= 2 ? 'really liked' : 'liked')

export function scoreCandidates(taste: Taste, candidates: readonly Candidate[], options: ScoreOptions): Pick[] {
  const now = options.now ?? new Date()
  const topSubjectScore = topEntries(taste.subjects, 1)[0]?.[1].score ?? 1
  const topAuthorScore = topEntries(taste.authors, 1)[0]?.[1].score ?? 1
  const recentNytCutoff = new Date(now.getTime() - 548 * 24 * 3600 * 1000) // ~18 months

  const seen = new Set<string>()
  const scored: Pick[] = []
  const seeds = new Map<string, string>()
  for (const c of candidates) {
    if (seen.has(c.workId)) continue
    seen.add(c.workId)
    const authors = c.authorNames.length ? [...new Set(c.authorNames)].join(', ') : null
    const key = bookKey(c.title, authors)
    if (options.excludeWorkIds.has(c.workId) || options.excludeBookKeys.has(key)) continue
    if (!c.title || c.title.length < 2 || JUNK_TITLE.test(c.title)) continue
    if (options.latinOnly && !mostlyLatin(c.title)) continue

    // Authors: a disliked author rules a book out; a liked one counts strongly.
    let authorScore = 0
    let authorReason: Affinity | null = null
    // Authors added by hand have no Open Library id, so they are known by name.
    const keys = new Set([...c.authorKeys, ...c.authorNames.map((n) => `name:${n.toLowerCase()}`)])
    for (const k of keys) {
      const a = taste.authors.get(k)
      if (!a) continue
      authorScore += a.score
      if (a.score > 0 && (!authorReason || a.score > authorReason.score)) authorReason = a
    }
    if (authorScore < 0) continue
    const authorPart = Math.min(1.5, authorScore / topAuthorScore)

    // Subjects: overlap with the person's taste, scaled so long subject lists don't dominate.
    const subs = normaliseSubjects(c.subjects, 40)
    let subjectScore = 0
    let subjectReason: Affinity | null = null
    for (const s of subs) {
      const a = taste.subjects.get(s)
      if (!a) continue
      subjectScore += a.score
      if (a.score > 0 && (!subjectReason || a.score > subjectReason.score)) subjectReason = a
    }
    const subjectPart = subs.length ? Math.max(-1, Math.min(2, subjectScore / Math.sqrt(subs.length) / (topSubjectScore || 1))) : 0
    if (taste.personalised && authorPart <= 0 && subjectPart <= 0.05) continue // nothing to do with their taste

    // Quality: the average rating, pulled towards a typical 3.7 until there are enough ratings.
    const bayes = (c.ratingsCount * (c.ratingsAverage ?? PRIOR_RATING) + PRIOR_WEIGHT * PRIOR_RATING) / (c.ratingsCount + PRIOR_WEIGHT)
    const quality = (bayes - PRIOR_RATING) * 1.2
    const popularity = Math.log10(1 + c.wantToRead) / 4

    const nytDate = latestNytDate(c.subjects)
    const onNytNow = options.nytBookKeys?.has(key) ?? false
    const bestseller = onNytNow || (nytDate !== null && nytDate >= recentNytCutoff)
    const trend = (c.trending ? 0.35 : 0) + (bestseller ? 0.5 : 0)
    const score = 1.2 * subjectPart + 0.9 * authorPart + quality + 0.3 * popularity + trend - (c.coverId ? 0 : 0.25)

    let reason: string
    let seed = ''
    if (!taste.personalised) reason = c.trending ? 'Popular with readers this week' : 'Well loved by readers'
    else if (authorReason && authorPart >= subjectPart) {
      reason = `Because you ${lovedOrLiked(authorReason.bestWeight)} ${authorReason.bestTitle}`
      seed = authorReason.bestTitle
    } else if (subjectReason) {
      reason = `${capitalise(subjectReason.label)}, like ${subjectReason.bestTitle}`
      seed = subjectReason.bestTitle
    }
    else reason = 'Matches books you like'

    scored.push({
      workId: c.workId,
      editionId: c.coverEditionId,
      title: c.title,
      authors,
      coverUrl: c.coverId ? `https://covers.openlibrary.org/b/id/${c.coverId}-L.jpg` : null,
      year: c.year,
      reason,
      badge: bestseller ? 'bestseller' : c.trending ? 'trending' : null,
      score: Math.round(score * 1000) / 1000,
    })
    seeds.set(c.workId, seed)
  }

  // Best first, at most two books by the same author so one favourite doesn't fill the list.
  scored.sort((a, b) => b.score - a.score)
  // …and no more than a third of the list leaning on any one favourite book.
  const limit = options.limit ?? 30
  const perAuthor = new Map<string, number>()
  const perSeed = new Map<string, number>()
  const picks: Pick[] = []
  for (const p of scored) {
    const lead = (p.authors ?? '').split(',')[0]!.trim().toLowerCase()
    const count = perAuthor.get(lead) ?? 0
    if (lead && count >= 2) continue
    const seed = seeds.get(p.workId) ?? ''
    const seedCount = perSeed.get(seed) ?? 0
    if (seed && seedCount >= Math.ceil(limit / 3)) continue
    perAuthor.set(lead, count + 1)
    perSeed.set(seed, seedCount + 1)
    picks.push(p)
    if (picks.length >= limit) break
  }
  return picks
}

// ─── A book you'd both like ──────────────────────────────────────────────────────

/** A book to weigh against two people's tastes: on the shelf, or found on Open Library. */
export interface SharedCandidate {
  /** The caller's key for the book. */
  id: string
  authorKeys: string[]
  authorNames: string[]
  /** Raw or normalised subjects. */
  subjects: string[]
}

export interface SharedPick {
  id: string
  reason: string
  score: number
}

/** How well a book fits one person's taste, on the same scale scoreCandidates uses
 *  (before quality and popularity), or null when they dislike one of its authors. */
function fit(taste: Taste, keys: Set<string>, subs: string[]): number | null {
  const topAuthor = topEntries(taste.authors, 1)[0]?.[1].score ?? 1
  const topSubject = topEntries(taste.subjects, 1)[0]?.[1].score ?? 1
  let author = 0
  for (const k of keys) author += taste.authors.get(k)?.score ?? 0
  if (author < 0) return null
  let subject = 0
  for (const s of subs) subject += taste.subjects.get(s)?.score ?? 0
  const subjectPart = subs.length ? Math.max(-1, Math.min(2, subject / Math.sqrt(subs.length) / (topSubject || 1))) : 0
  return 1.2 * subjectPart + 0.9 * Math.min(1.5, author / topAuthor)
}

/**
 * Books two people would both enjoy. A book qualifies only through something both
 * of them like (an author, or a subject), which is also the reason given; it ranks
 * by how well it suits whichever of them it suits less, so neither is just along
 * for the ride.
 */
export function sharedPicks(a: Taste, b: Taste, candidates: readonly SharedCandidate[], limit = 12): SharedPick[] {
  if (!a.personalised || !b.personalised) return []
  const relative = (taste: Taste, map: 'authors' | 'subjects', key: string) => {
    const top = topEntries(taste[map], 1)[0]?.[1].score ?? 1
    return (taste[map].get(key)?.score ?? 0) / (top || 1)
  }
  const scored: (SharedPick & { lead: string })[] = []
  for (const c of candidates) {
    const keys = new Set([...c.authorKeys, ...c.authorNames.map((n) => `name:${n.toLowerCase()}`)])
    const subs = normaliseSubjects(c.subjects, 40)
    const fitA = fit(a, keys, subs)
    const fitB = fit(b, keys, subs)
    if (fitA === null || fitB === null || fitA <= 0.05 || fitB <= 0.05) continue

    // The thing they share that this book has most of.
    let reason: string | null = null
    let best = 0
    for (const k of keys) {
      const shared = Math.min(relative(a, 'authors', k), relative(b, 'authors', k))
      if (shared > best) {
        best = shared
        reason = `You both like ${a.authors.get(k)!.label}`
      }
    }
    if (!reason) {
      for (const s of subs) {
        const shared = Math.min(relative(a, 'subjects', s), relative(b, 'subjects', s))
        if (shared > best) {
          best = shared
          reason = `${capitalise(s)}, a favourite with you both`
        }
      }
    }
    if (!reason) continue
    const score = Math.min(fitA, fitB) + 0.1 * Math.max(fitA, fitB)
    scored.push({ id: c.id, reason, score: Math.round(score * 1000) / 1000, lead: c.authorKeys[0] ?? c.authorNames[0]?.toLowerCase() ?? '' })
  }
  scored.sort((x, y) => y.score - x.score)
  // At most two by one author.
  const perAuthor = new Map<string, number>()
  const picks: SharedPick[] = []
  for (const { lead, ...p } of scored) {
    const count = perAuthor.get(lead) ?? 0
    if (lead && count >= 2) continue
    perAuthor.set(lead, count + 1)
    picks.push(p)
    if (picks.length >= limit) break
  }
  return picks
}

// ─── New releases ────────────────────────────────────────────────────────────────

/** An author counts as liked from one ★4 book (or several read ones), not one shrug. */
const LIKED_AUTHOR = 2

/** The authors to watch for new books: the best liked ones, strongest first. */
export function likedAuthors(taste: Taste, n: number): [string, Affinity][] {
  return topEntries(taste.authors, 40)
    .filter(([, a]) => a.score >= LIKED_AUTHOR)
    .slice(0, n)
}

export interface NewRelease {
  workId: string
  editionId: string | null
  title: string
  authors: string | null
  coverUrl: string | null
  year: number
  /** e.g. "New from Ursula K. Le Guin". */
  reason: string
}

/** Reissues dressed as new books: illustrated, omnibus and graphic-novel editions, and "A / B" two-in-ones. */
const REISSUE = /\b(illustrated|illustrations|graphic novel|omnibus|box(ed)? set|collection|anniversary|edici[oó]n|edition)\b|\s\/\s/i

export interface NewReleaseOptions {
  excludeWorkIds: Set<string>
  excludeBookKeys: Set<string>
  sinceYear: number
  /** Book keys of the authors' older works: a "new" work with one of these titles is a reissue. */
  olderBookKeys?: Set<string>
  /** MARC codes the person reads in; when set, a book must be listed in one of them. */
  languages?: Set<string>
  limit?: number
}

/**
 * Recent books (published since `sinceYear`, and no later than next year) by authors
 * the person likes, newest first. Open Library lists every translation and reissue
 * as its own work with a recent date, so those are weeded out: books not in a
 * language they read, titles the author published before, and special editions.
 * Also leaves out what they already have, have wished for or dismissed, and box sets,
 * summaries and study guides.
 */
export function pickNewReleases(taste: Taste, candidates: readonly Candidate[], options: NewReleaseOptions): NewRelease[] {
  const liked = new Map(likedAuthors(taste, 40))
  const seen = new Set<string>()
  const seenKeys = new Set<string>()
  const out: (NewRelease & { weight: number })[] = []
  for (const c of candidates) {
    if (seen.has(c.workId) || options.excludeWorkIds.has(c.workId)) continue
    seen.add(c.workId)
    // Dated years ahead: a placeholder, not an announcement.
    if (c.year === null || c.year < options.sinceYear || c.year > options.sinceYear + 2) continue
    if (!c.title || isJunkTitle(c.title) || REISSUE.test(c.title)) continue
    if (options.languages?.size && !(c.languages ?? []).some((l) => options.languages!.has(l))) continue
    const authors = c.authorNames.length ? [...new Set(c.authorNames)].join(', ') : null
    const key = bookKey(c.title, authors)
    if (options.excludeBookKeys.has(key) || options.olderBookKeys?.has(key) || seenKeys.has(key)) continue
    seenKeys.add(key)
    const keys = [...c.authorKeys, ...c.authorNames.map((name) => `name:${name.toLowerCase()}`)]
    const author = keys.map((k) => liked.get(k)).find((a): a is Affinity => !!a)
    if (!author) continue
    out.push({
      workId: c.workId,
      editionId: c.coverEditionId,
      title: c.title,
      authors,
      coverUrl: c.coverId ? `https://covers.openlibrary.org/b/id/${c.coverId}-L.jpg` : null,
      year: c.year,
      reason: `New from ${author.label}`,
      weight: author.score,
    })
  }
  out.sort((a, b) => b.year - a.year || b.weight - a.weight)
  return out.slice(0, options.limit ?? 12).map(({ weight: _, ...r }) => r)
}
