/**
 * Literary DNA: a profile of each reader's tastes from everything they've read,
 * and how the household's tastes compare. Worked out from data Folio already keeps
 * (Open Library subjects, page counts, first publication years, ratings and author
 * countries), so it costs no outside requests.
 */
import type { DnaComparison, DnaResponse, ReaderDna } from '../../shared/api'
import type { Env } from '../env'
import type { SessionUser } from '../db/users'
import { listHouseholdMembers } from '../db/users'
import { effective, PAGES_SQL, YEAR_SQL } from '../db/editions'
import { normaliseSubjects } from '../recommend/engine'

interface Row {
  user_id: string
  edition_id: string
  title: string
  authors: string | null
  cover_url: string | null
  pages: number | null
  year: number | null
  rating: number | null
  subjects: string | null
  countries: string | null
}

const ERAS = [
  { label: 'Before 1900', max: 1899 },
  { label: '1900–1949', max: 1949 },
  { label: '1950–1999', max: 1999 },
  { label: '2000–2014', max: 2014 },
  { label: '2015 on', max: Infinity },
]

const NONFICTION = /\bnon-?fiction\b|\bbiography\b|\bmemoir|\bhistory\b|\bessays?\b|\bself-help\b|\bscience\b(?! fiction)|\bpsychology\b|\bphilosophy\b|\bpolitic|\beconomics\b|\bcookery\b|\btravel\b/i
const FICTION = /\bfiction\b|\bnovels?\b|\bstories\b|\bfantasy\b|\bromance\b|\bthrillers?\b|\bmystery\b|\bdetective\b|\bpoetry\b|\bplays?\b/i

function parseList(json: string | null): string[] {
  try {
    const v = json ? JSON.parse(json) : []
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

function kindOf(raw: string[]): 'fiction' | 'nonfiction' | null {
  if (!raw.length) return null
  if (raw.some((s) => /\bnon-?fiction\b/i.test(s))) return 'nonfiction'
  if (raw.some((s) => FICTION.test(s) && !/\bnon-?fiction\b/i.test(s))) return 'fiction'
  return raw.some((s) => NONFICTION.test(s)) ? 'nonfiction' : null
}

const median = (values: number[]) => {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length / 2
  return sorted.length % 2 ? sorted[Math.floor(mid)]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2)
}

const authorList = (authors: string | null) =>
  (authors ?? '')
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean)
    .slice(0, 3)

/** Each reader's subject counts, kept for the comparison. */
function profile(memberId: string, rows: Row[]): { dna: ReaderDna; subjects: Map<string, number>; withSubjects: number } {
  const subjects = new Map<string, number>()
  let withSubjects = 0
  const fiction = { fiction: 0, nonfiction: 0 }
  for (const r of rows) {
    const raw = parseList(r.subjects)
    const themes = normaliseSubjects(raw, 12)
    if (themes.length) withSubjects++
    for (const t of themes) subjects.set(t, (subjects.get(t) ?? 0) + 1)
    const kind = kindOf(raw)
    if (kind) fiction[kind]++
  }
  const themes = [...subjects]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([name, n]) => ({ name, share: withSubjects ? Math.round((n / withSubjects) * 100) / 100 : 0 }))

  const pages = rows.filter((r) => r.pages).map((r) => r.pages!)
  const length = {
    short: pages.filter((p) => p < 250).length,
    medium: pages.filter((p) => p >= 250 && p <= 450).length,
    long: pages.filter((p) => p > 450).length,
    averagePages: pages.length ? Math.round(pages.reduce((a, b) => a + b, 0) / pages.length) : null,
  }

  const years = rows.filter((r) => r.year !== null && r.year > 0 && r.year <= 3000).map((r) => r.year!)
  const eras = ERAS.map((e, i) => ({ label: e.label, count: years.filter((y) => y <= e.max && (i === 0 || y > ERAS[i - 1]!.max)).length }))

  const rated = rows.filter((r) => r.rating)
  const ratings = {
    average: rated.length ? Math.round((rated.reduce((a, r) => a + r.rating!, 0) / rated.length) * 10) / 10 : null,
    rated: rated.length,
    generous: rated.length ? Math.round((rated.filter((r) => r.rating! >= 4).length / rated.length) * 100) / 100 : null,
  }

  const byAuthor = new Map<string, number>()
  for (const r of rows) for (const a of authorList(r.authors)) byAuthor.set(a, (byAuthor.get(a) ?? 0) + 1)
  const returningBooks = rows.filter((r) => authorList(r.authors).some((a) => (byAuthor.get(a) ?? 0) > 1)).length
  const [favourite] = [...byAuthor].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const authors = {
    distinct: byAuthor.size,
    returning: rows.length ? Math.round((returningBooks / rows.length) * 100) / 100 : null,
    favourite: favourite && favourite[1] > 1 ? favourite[0] : null,
  }

  const countryCodes = new Set<string>()
  for (const r of rows) for (const c of parseList(r.countries)) countryCodes.add(c)

  const dna: ReaderDna = {
    memberId,
    booksRead: rows.length,
    themes,
    length,
    eras,
    medianYear: median(years),
    fiction,
    ratings,
    authors,
    countries: countryCodes.size,
    traits: [],
  }
  dna.traits = traitsOf(dna)
  return { dna, subjects, withSubjects }
}

/** A few plain words for the profile. Only said when there's enough to go on. */
export function traitsOf(d: ReaderDna): string[] {
  const traits: string[] = []
  const counted = d.length.short + d.length.medium + d.length.long
  if (counted >= 5) {
    if (d.length.long / counted >= 0.4) traits.push('Drawn to long books')
    else if (d.length.short / counted >= 0.5) traits.push('Fond of short books')
  }
  const dated = d.eras.reduce((n, e) => n + e.count, 0)
  if (dated >= 5 && d.medianYear !== null) {
    if (d.medianYear < 1950) traits.push('Leans classic')
    else if (d.medianYear >= 2015) traits.push('Reads what’s new')
  }
  const kinds = d.fiction.fiction + d.fiction.nonfiction
  if (kinds >= 5) {
    if (d.fiction.fiction / kinds >= 0.85) traits.push('Lives in fiction')
    else if (d.fiction.nonfiction / kinds >= 0.6) traits.push('Mostly non-fiction')
  }
  if (d.booksRead >= 6) {
    if ((d.authors.returning ?? 0) >= 0.5) traits.push('Loyal to favourite authors')
    else if (d.authors.distinct / d.booksRead >= 0.85) traits.push('Always trying new authors')
  }
  if (d.countries >= 10) traits.push('Well travelled')
  if (d.ratings.rated >= 5) {
    if ((d.ratings.generous ?? 0) >= 0.8) traits.push('Generous with stars')
    else if ((d.ratings.average ?? 5) <= 3) traits.push('Hard to please')
  }
  const top = d.themes[0]
  if (top && top.share >= 0.4 && d.booksRead >= 5) traits.push(`Devoted to ${top.name}`)
  return traits
}

/** Cosine similarity of two readers' subject counts, as 0–100. */
export function similarity(a: Map<string, number>, b: Map<string, number>): number {
  let dot = 0
  let na = 0
  let nb = 0
  for (const [k, v] of a) {
    na += v * v
    dot += v * (b.get(k) ?? 0)
  }
  for (const v of b.values()) nb += v * v
  return na && nb ? Math.round((dot / Math.sqrt(na * nb)) * 100) : 0
}

export async function getDna(env: Env, user: SessionUser): Promise<DnaResponse> {
  const [members, { results }] = await Promise.all([
    listHouseholdMembers(env.DB, user.householdId),
    env.DB.prepare(
      `SELECT r.user_id, r.edition_id, r.rating, ${effective('title')} AS title, ${effective('authors_text')} AS authors, ${effective('cover_url')} AS cover_url,
         ${PAGES_SQL} AS pages, ${YEAR_SQL} AS year, w.subjects,
         (SELECT json_group_array(a.country_code) FROM edition_authors ea JOIN authors a ON a.id = ea.author_id
            WHERE ea.edition_id = e.id AND a.country_code IS NOT NULL) AS countries
       FROM reading_states r
       JOIN users u ON u.id = r.user_id AND u.household_id = ?1
       JOIN editions e ON e.id = r.edition_id
       LEFT JOIN works w ON w.id = e.work_id
       LEFT JOIN household_edition_overrides o ON o.household_id = ?1 AND o.edition_id = e.id
       WHERE r.status = 'read'`,
    )
      .bind(user.householdId)
      .all<Row>(),
  ])
  const ids = [user.id, ...members.map((m) => m.id).filter((id) => id !== user.id)]
  const profiles = ids.map((id) => profile(id, results.filter((r) => r.user_id === id)))
  const mine = profiles[0]!

  const loved = (id: string) => new Map(results.filter((r) => r.user_id === id && (r.rating ?? 0) >= 4).map((r) => [r.edition_id, r]))
  const myLoved = loved(user.id)
  const topNames = (p: (typeof profiles)[number]) => new Set(p.dna.themes.map((t) => t.name))
  const comparisons: DnaComparison[] = profiles.slice(1).map((other) => {
    const theirLoved = loved(other.dna.memberId)
    const mineTop = topNames(mine)
    const theirsTop = topNames(other)
    const shareOf = (p: (typeof profiles)[number], name: string) => (p.withSubjects ? Math.round(((p.subjects.get(name) ?? 0) / p.withSubjects) * 100) / 100 : 0)
    const themes = [...new Set([...mineTop, ...theirsTop])]
      .map((name) => ({ name, mine: shareOf(mine, name), theirs: shareOf(other, name) }))
      .sort((a, b) => b.mine + b.theirs - (a.mine + a.theirs) || a.name.localeCompare(b.name))
      .slice(0, 8)
    return {
      memberId: other.dna.memberId,
      similarity: similarity(mine.subjects, other.subjects),
      themes,
      sharedThemes: [...mineTop].filter((t) => theirsTop.has(t)),
      onlyMine: [...mineTop].filter((t) => !other.subjects.has(t)).slice(0, 4),
      onlyTheirs: [...theirsTop].filter((t) => !mine.subjects.has(t)).slice(0, 4),
      bothLoved: [...myLoved.values()]
        .filter((r) => theirLoved.has(r.edition_id))
        .slice(0, 12)
        .map((r) => ({ editionId: r.edition_id, title: r.title, authors: r.authors, coverUrl: r.cover_url })),
    }
  })
  return { readers: profiles.map((p) => p.dna), comparisons }
}
