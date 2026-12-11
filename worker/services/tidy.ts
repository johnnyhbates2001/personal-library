/**
 * Tidy-up list: books on the shelf with gaps in what Folio knows (no cover, no page
 * count, an author with no country, typed in by hand and not linked), and books the household owns in more than one
 * edition. Each points to where it can be fixed.
 */
import type { TidyBook, TidyResponse } from '../../shared/api'
import type { Env } from '../env'
import type { SessionUser } from '../db/users'
import { effective, PAGES_SQL } from '../db/editions'

const LIMIT = 100

export async function getTidyList(env: Env, user: SessionUser): Promise<TidyResponse> {
  const db = env.DB
  const base = `
    WITH owned AS (SELECT DISTINCT edition_id FROM library_items WHERE household_id = ?1)
    SELECT e.id AS edition_id, ${effective('title')} AS title, ${effective('authors_text')} AS authors, ${effective('cover_url')} AS cover_url,
      ${PAGES_SQL} AS pages, e.work_id, e.source
    FROM owned
    JOIN editions e ON e.id = owned.edition_id
    LEFT JOIN household_edition_overrides o ON o.household_id = ?1 AND o.edition_id = e.id`
  const [covers, pages, countries, twice, unlinked] = await db.batch<Record<string, unknown>>([
    db.prepare(`SELECT * FROM (${base}) WHERE cover_url IS NULL ORDER BY title COLLATE NOCASE`).bind(user.householdId),
    db.prepare(`SELECT * FROM (${base}) WHERE pages IS NULL ORDER BY title COLLATE NOCASE`).bind(user.householdId),
    db.prepare(
      `SELECT b.*, (SELECT json_group_array(json_object('id', a.id, 'name', a.name)) FROM edition_authors ea JOIN authors a ON a.id = ea.author_id
          WHERE ea.edition_id = b.edition_id AND a.country_code IS NULL) AS unplaced
       FROM (${base}) b
       WHERE EXISTS (SELECT 1 FROM edition_authors ea JOIN authors a ON a.id = ea.author_id WHERE ea.edition_id = b.edition_id AND a.country_code IS NULL)
       ORDER BY b.authors COLLATE NOCASE, b.title COLLATE NOCASE`,
    ).bind(user.householdId),
    db.prepare(
      `SELECT b.*, w.title AS work_title FROM (${base}) b JOIN works w ON w.id = b.work_id
       WHERE b.work_id IN (
         SELECT e2.work_id FROM library_items li JOIN editions e2 ON e2.id = li.edition_id
         WHERE li.household_id = ?1 AND e2.work_id IS NOT NULL
         GROUP BY e2.work_id HAVING COUNT(DISTINCT li.edition_id) > 1)
       ORDER BY w.title COLLATE NOCASE, b.title COLLATE NOCASE`,
    ).bind(user.householdId),
    db.prepare(`SELECT * FROM (${base}) WHERE source = 'manual' AND work_id IS NULL ORDER BY title COLLATE NOCASE`).bind(user.householdId),
  ])

  const toBook = (r: Record<string, unknown>): TidyBook => ({
    editionId: r.edition_id as string,
    title: r.title as string,
    authors: (r.authors as string | null) ?? null,
    coverUrl: (r.cover_url as string | null) ?? null,
  })
  const list = (rows: Record<string, unknown>[]) => ({ total: rows.length, books: rows.slice(0, LIMIT).map(toBook) })

  const editions = new Map<string, { workTitle: string; books: TidyBook[] }>()
  for (const r of twice!.results) {
    const key = r.work_id as string
    const group = editions.get(key) ?? { workTitle: r.work_title as string, books: [] }
    group.books.push(toBook(r))
    editions.set(key, group)
  }

  return {
    notLinked: list(unlinked!.results),
    noCover: list(covers!.results),
    noPages: list(pages!.results),
    noCountry: {
      total: countries!.results.length,
      books: countries!.results.slice(0, LIMIT).map((r) => ({ ...toBook(r), authorsWithoutCountry: JSON.parse(r.unplaced as string) as { id: string; name: string }[] })),
    },
    twoEditions: [...editions.values()],
  }
}
