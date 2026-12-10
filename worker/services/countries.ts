/**
 * "Around the world": which countries your books' authors come from, or where their
 * stories are set, for the map. Both are looked up on Wikidata in the background
 * (see enrichAuthors and enrichSettings).
 */
import type { CountriesResponse, CountryBasis, CountryBooks, CountryToRead, CountryToReadBook } from '../../shared/api'
import type { Env } from '../env'
import type { SessionUser } from '../db/users'
import { effective } from '../db/editions'
import { badRequest } from '../lib/http'

/** Wikidata's formal names for a few countries, as people say them. */
const SHORT_NAMES: Record<string, string> = {
  'Kingdom of the Netherlands': 'Netherlands',
  'Kingdom of Denmark': 'Denmark',
  "People's Republic of China": 'China',
  'Republic of Ireland': 'Ireland',
  'Realm of New Zealand': 'New Zealand',
  'Republic of the Congo': 'Congo',
  'Democratic Republic of the Congo': 'DR Congo',
  'Federated States of Micronesia': 'Micronesia',
}
export const shortCountryName = (name: string) => SHORT_NAMES[name] ?? name

/** Whose books: what someone in the household has read, or the shared shelf. */
export type CountryScope = { kind: 'read'; userId: string } | { kind: 'shelf' }

export async function getCountries(env: Env, user: SessionUser, scope: CountryScope, basis: CountryBasis = 'authors'): Promise<CountriesResponse> {
  if (scope.kind === 'read' && scope.userId !== user.id) {
    // Housemates' reading is visible within the household, nobody else's.
    const member = await env.DB.prepare('SELECT 1 AS ok FROM users WHERE id = ? AND household_id = ?').bind(scope.userId, user.householdId).first()
    if (!member) throw badRequest('That isn’t someone in your household.')
  }
  const books = await placedBooks(env, user, scope.kind === 'shelf' ? SHELF : READ, scope.kind === 'read' ? scope.userId : null, basis)

  const byCode = new Map<string, CountryBooks>()
  let unknown = 0
  for (const b of books) {
    if (!b.places.length) unknown++
    for (const c of b.places) {
      const entry = byCode.get(c.code) ?? { code: c.code, name: c.name, books: [] }
      entry.books.push({ editionId: b.editionId, title: b.title, authors: b.authors, coverUrl: b.coverUrl, ...(basis === 'settings' ? { place: c.place } : {}) })
      byCode.set(c.code, entry)
    }
  }
  const countries = [...byCode.values()].sort((a, b) => b.books.length - a.books.length || a.name.localeCompare(b.name))
  const toRead = scope.kind === 'read' && scope.userId === user.id ? await booksToRead(env, user, basis, new Set(byCode.keys())) : []
  return { basis, countries, unknown, total: books.length, toRead }
}

/** Editions on the household shelf (?2 unused). */
const SHELF = 'SELECT DISTINCT edition_id FROM library_items WHERE household_id = ?1 AND ?2 IS NULL'
/** Editions someone has read. */
const READ = "SELECT edition_id FROM reading_states WHERE user_id = ?2 AND status = 'read'"
/** Books on the shelf you haven't started. */
const SHELF_UNREAD = `SELECT DISTINCT li.edition_id FROM library_items li WHERE li.household_id = ?1
  AND NOT EXISTS (SELECT 1 FROM reading_states r WHERE r.user_id = ?2 AND r.edition_id = li.edition_id AND r.status IN ('reading', 'read'))
  AND NOT EXISTS (SELECT 1 FROM wishlist_items wi WHERE wi.user_id = ?2 AND wi.edition_id = li.edition_id)`
/** Your wishlist. */
const WISHLIST = 'SELECT edition_id FROM wishlist_items WHERE user_id = ?2'

interface Place {
  code: string
  name: string
  place: string
}

interface PlacedBook {
  editionId: string
  title: string
  authors: string | null
  coverUrl: string | null
  /** One entry per country (places in the same country joined: "London, Yorkshire"). */
  places: Place[]
}

/** The books a query picks out, each with its countries: its authors', or where it's set. */
async function placedBooks(env: Env, user: SessionUser, source: string, userId: string | null, basis: CountryBasis): Promise<PlacedBook[]> {
  const places =
    basis === 'authors'
      ? `(SELECT json_group_array(json_object('code', a.country_code, 'name', a.country_name))
           FROM edition_authors ea JOIN authors a ON a.id = ea.author_id
           WHERE ea.edition_id = e.id AND a.country_code IS NOT NULL)`
      : `(SELECT w.settings FROM works w WHERE w.id = e.work_id)`
  const { results } = await env.DB.prepare(
    `WITH b AS (${source})
     SELECT e.id AS edition_id, ${effective('title')} AS title, ${effective('authors_text')} AS authors, ${effective('cover_url')} AS cover_url,
       ${places} AS places
     FROM b
     JOIN editions e ON e.id = b.edition_id
     LEFT JOIN household_edition_overrides o ON o.household_id = ?1 AND o.edition_id = e.id
     ORDER BY ${effective('title')} COLLATE NOCASE`,
  )
    .bind(user.householdId, userId)
    .all<{ edition_id: string; title: string; authors: string | null; cover_url: string | null; places: string | null }>()

  return results.map((r) => {
    let raw: { code: string; name: string; place?: string }[] = []
    try {
      raw = r.places ? JSON.parse(r.places) : []
    } catch {
      raw = []
    }
    // Co-authors (or several places) in one country count the book there once.
    const byCode = new Map<string, Place>()
    for (const x of raw) {
      if (!x?.code || !x.name) continue
      const current = byCode.get(x.code)
      const place = x.place && x.place !== x.name ? x.place : null
      if (!current) byCode.set(x.code, { code: x.code, name: shortCountryName(x.name), place: place ?? shortCountryName(x.name) })
      else if (place && !current.place.split(', ').includes(place)) {
        current.place = current.place === current.name ? place : `${current.place}, ${place}`
      }
    }
    return { editionId: r.edition_id, title: r.title, authors: r.authors, coverUrl: r.cover_url, places: [...byCode.values()] }
  })
}

const MAX_TO_READ = 12

/**
 * Books you could read next from each country: unread on the shelf, on your
 * wishlist and (for authors) your Discover picks by authors Folio has placed.
 * Countries you haven't read from yet come first.
 */
async function booksToRead(env: Env, user: SessionUser, basis: CountryBasis, readFrom: Set<string>): Promise<CountryToRead[]> {
  const [shelf, wishlist] = await Promise.all([
    placedBooks(env, user, SHELF_UNREAD, user.id, basis),
    placedBooks(env, user, WISHLIST, user.id, basis),
  ])
  const byCode = new Map<string, CountryToRead>()
  const seen = new Set<string>()
  const add = (code: string, name: string, book: CountryToReadBook) => {
    const entry = byCode.get(code) ?? { code, name, books: [] }
    const key = `${code}|${book.editionId ?? book.workId}`
    if (seen.has(key) || entry.books.length >= MAX_TO_READ) return
    seen.add(key)
    entry.books.push(book)
    byCode.set(code, entry)
  }
  for (const [list, source] of [
    [wishlist, 'wishlist'],
    [shelf, 'shelf'],
  ] as const) {
    for (const b of list) {
      for (const c of b.places) add(c.code, c.name, { editionId: b.editionId, workId: null, title: b.title, authors: b.authors, coverUrl: b.coverUrl, source })
    }
  }

  if (basis === 'authors') {
    // Discover picks name their authors; those Folio already knows have a country.
    const { results: picks } = await env.DB.prepare('SELECT ol_work_id, title, authors, cover_url FROM recommendations WHERE user_id = ? ORDER BY rank LIMIT 60')
      .bind(user.id)
      .all<{ ol_work_id: string; title: string; authors: string | null; cover_url: string | null }>()
    const firstAuthor = (a: string | null) => a?.split(',')[0]?.trim().toLowerCase() ?? ''
    const names = [...new Set(picks.map((p) => firstAuthor(p.authors)).filter(Boolean))].slice(0, 90)
    if (names.length) {
      const { results: known } = await env.DB.prepare(
        `SELECT lower(name) AS name, country_code, country_name FROM authors
         WHERE country_code IS NOT NULL AND lower(name) IN (${names.map(() => '?').join(', ')})`,
      )
        .bind(...names)
        .all<{ name: string; country_code: string; country_name: string }>()
      // The same name for people from two countries: too ambiguous to guess.
      const countryOf = new Map<string, { code: string; name: string } | null>()
      for (const k of known) {
        const current = countryOf.get(k.name)
        countryOf.set(k.name, current === undefined || current?.code === k.country_code ? { code: k.country_code, name: k.country_name } : null)
      }
      for (const p of picks) {
        const c = countryOf.get(firstAuthor(p.authors))
        if (c) add(c.code, shortCountryName(c.name), { editionId: null, workId: p.ol_work_id, title: p.title, authors: p.authors, coverUrl: p.cover_url, source: 'discover' })
      }
    }
  }

  return [...byCode.values()].sort(
    (a, b) => Number(readFrom.has(a.code)) - Number(readFrom.has(b.code)) || b.books.length - a.books.length || a.name.localeCompare(b.name),
  )
}
