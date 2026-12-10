/**
 * "Around the world": which countries your books' authors come from, for the map.
 * Countries are looked up on Wikidata in the background (see enrichAuthors).
 */
import type { CountriesResponse, CountryBooks } from '../../shared/api'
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

export async function getCountries(env: Env, user: SessionUser, scope: CountryScope): Promise<CountriesResponse> {
  if (scope.kind === 'read' && scope.userId !== user.id) {
    // Housemates' reading is visible within the household, nobody else's.
    const member = await env.DB.prepare('SELECT 1 AS ok FROM users WHERE id = ? AND household_id = ?').bind(scope.userId, user.householdId).first()
    if (!member) throw badRequest('That isn’t someone in your household.')
  }
  return buildCountries(env, user, scope)
}

async function buildCountries(env: Env, user: SessionUser, scope: CountryScope): Promise<CountriesResponse> {
  const source =
    scope.kind === 'shelf'
      ? 'SELECT DISTINCT edition_id FROM library_items WHERE household_id = ?1 AND ?2 IS NULL'
      : "SELECT edition_id FROM reading_states WHERE user_id = ?2 AND status = 'read'"
  const { results } = await env.DB.prepare(
    `WITH b AS (${source})
     SELECT e.id AS edition_id, ${effective('title')} AS title, ${effective('authors_text')} AS authors, ${effective('cover_url')} AS cover_url,
       (SELECT json_group_array(json_object('code', a.country_code, 'name', a.country_name))
          FROM edition_authors ea JOIN authors a ON a.id = ea.author_id
          WHERE ea.edition_id = e.id AND a.country_code IS NOT NULL) AS countries
     FROM b
     JOIN editions e ON e.id = b.edition_id
     LEFT JOIN household_edition_overrides o ON o.household_id = ?1 AND o.edition_id = e.id
     ORDER BY ${effective('title')} COLLATE NOCASE`,
  )
    .bind(user.householdId, scope.kind === 'read' ? scope.userId : null)
    .all<{ edition_id: string; title: string; authors: string | null; cover_url: string | null; countries: string }>()

  const byCode = new Map<string, CountryBooks>()
  let unknown = 0
  for (const r of results) {
    const countries = JSON.parse(r.countries) as { code: string; name: string }[]
    if (!countries.length) unknown++
    // Co-authors from one country count the book there once.
    for (const c of new Map(countries.map((x) => [x.code, x])).values()) {
      const entry = byCode.get(c.code) ?? { code: c.code, name: shortCountryName(c.name), books: [] }
      entry.books.push({ editionId: r.edition_id, title: r.title, authors: r.authors, coverUrl: r.cover_url })
      byCode.set(c.code, entry)
    }
  }
  return {
    countries: [...byCode.values()].sort((a, b) => b.books.length - a.books.length || a.name.localeCompare(b.name)),
    unknown,
    total: results.length,
  }
}
