/**
 * "More like this" on a book's page: books by the same author or about the same
 * things, from the household's shelf first, then from Open Library.
 */
import type { ReadingStatus, RelatedBook, RelatedResponse } from '../../shared/api'
import type { Env } from '../env'
import type { SessionUser } from '../db/users'
import { effective } from '../db/editions'
import { bookKey, normaliseSubjects } from '../recommend/engine'
import { relatedElsewhere, relatedOnShelf, type RelatedSource, type ShelfBook } from '../recommend/related'
import { fetchWorkSubjects, searchCandidates, type DiscoverQuery } from '../providers/discover'
import { providerContext } from './catalog'
import { getBookDetail } from './library'
import { ISO_TO_MARC } from './recommendations'

interface Row {
  edition_id: string
  title: string
  authors_text: string | null
  cover_url: string | null
  series: string | null
  work_row_id: string | null
  ol_work_id: string | null
  subjects: string | null
  subjects_fetched_at: number | null
  owned: number
  my_status: ReadingStatus | null
  authors_json: string
}

function parseList<T>(text: string | null): T[] {
  try {
    const value = JSON.parse(text ?? '[]') as unknown
    return Array.isArray(value) ? (value as T[]) : []
  } catch {
    return []
  }
}

/** Every book the household can see: owned, wished for, or in someone's reading history. */
async function householdBooks(db: D1Database, user: SessionUser): Promise<Row[]> {
  const { results } = await db
    .prepare(
      `WITH seen AS (
         SELECT edition_id FROM library_items WHERE household_id = ?1
         UNION SELECT r.edition_id FROM reading_states r JOIN users u ON u.id = r.user_id WHERE u.household_id = ?1
         UNION SELECT w.edition_id FROM wishlist_items w JOIN users u ON u.id = w.user_id WHERE u.household_id = ?1
       )
       SELECT e.id AS edition_id, ${effective('title')} AS title, ${effective('authors_text')} AS authors_text, ${effective('cover_url')} AS cover_url,
         ${effective('series_name')} AS series, wk.id AS work_row_id, wk.ol_work_id, wk.subjects, wk.subjects_fetched_at,
         EXISTS (SELECT 1 FROM library_items li WHERE li.household_id = ?1 AND li.edition_id = e.id) AS owned,
         (SELECT r.status FROM reading_states r WHERE r.user_id = ?2 AND r.edition_id = e.id) AS my_status,
         (SELECT json_group_array(json_object('key', ak, 'name', an)) FROM (
            SELECT COALESCE(a.ol_author_id, 'name:' || lower(a.name)) AS ak, a.name AS an
            FROM edition_authors ea JOIN authors a ON a.id = ea.author_id WHERE ea.edition_id = e.id ORDER BY ea.position)) AS authors_json
       FROM seen
       JOIN editions e ON e.id = seen.edition_id
       LEFT JOIN works wk ON wk.id = e.work_id
       LEFT JOIN household_edition_overrides o ON o.household_id = ?1 AND o.edition_id = e.id`,
    )
    .bind(user.householdId, user.id)
    .all<Row>()
  return results
}

export async function getRelatedBooks(env: Env, user: SessionUser, editionId: string): Promise<RelatedResponse> {
  const book = await getBookDetail(env, user, editionId) // 404 unless the household can see it
  const rows = await householdBooks(env.DB, user)
  const self = rows.find((r) => r.edition_id === editionId)
  if (!self) return { onShelf: [], elsewhere: [] }

  // A book saved before Folio kept subjects: look them up once and keep them.
  let subjects = parseList<string>(self.subjects)
  if (self.work_row_id && self.ol_work_id && self.subjects_fetched_at === null) {
    const fetched = await fetchWorkSubjects(self.ol_work_id, providerContext(env)).catch(() => null)
    if (fetched) {
      subjects = fetched
      await env.DB.prepare('UPDATE works SET subjects = ?, subjects_fetched_at = ? WHERE id = ?').bind(JSON.stringify(fetched), Date.now(), self.work_row_id).run()
    }
  }
  const source: RelatedSource = {
    title: self.title,
    authors: parseList<{ key: string; name: string }>(self.authors_json),
    subjects,
    series: self.series,
  }

  // Other editions of the same book aren't "like" it: they are it.
  const others = rows.filter((r) => r.edition_id !== editionId && !(self.work_row_id && r.work_row_id === self.work_row_id))
  const byId = new Map(others.map((r) => [r.edition_id, r]))
  const shelfBooks: ShelfBook[] = others.map((r) => ({
    id: r.edition_id,
    title: r.title,
    authors: parseList<{ key: string; name: string }>(r.authors_json),
    subjects: parseList<string>(r.subjects),
    series: r.series,
  }))
  const onShelf: RelatedBook[] = relatedOnShelf(source, shelfBooks).map(({ book: b, reason }) => {
    const r = byId.get(b.id)!
    return { editionId: r.edition_id, workId: null, title: r.title, authors: r.authors_text, coverUrl: r.cover_url, reason, owned: r.owned === 1, myStatus: r.my_status }
  })

  return { onShelf, elsewhere: await fromOpenLibrary(env, user, source, book.edition.language, rows) }
}

/** Up to three cached searches: the first author's best-rated books, and the best in
 *  the book's two main subjects. Any failure just means fewer suggestions. */
async function fromOpenLibrary(env: Env, user: SessionUser, source: RelatedSource, language: string | null, rows: Row[]): Promise<RelatedBook[]> {
  const queries: DiscoverQuery[] = []
  const author = source.authors[0]
  if (author && !author.key.startsWith('name:')) queries.push({ q: `author_key:${author.key}`, sort: 'rating', limit: 15, trending: false })
  const marc = language ? ISO_TO_MARC[language] : undefined
  for (const s of normaliseSubjects(source.subjects, 30).slice(0, 2)) {
    queries.push({ q: `subject:"${s.replace(/["\\]/g, '')}" ratings_count:[10 TO *]${marc ? ` language:${marc}` : ''}`, sort: 'rating', limit: 15, trending: false })
  }
  if (!queries.length) return []

  const ctx = providerContext(env)
  const [results, dismissed] = await Promise.all([
    Promise.all(queries.map((q) => searchCandidates(q, ctx))),
    env.DB.prepare('SELECT ol_work_id FROM recommendation_dismissals WHERE user_id = ?').bind(user.id).all<{ ol_work_id: string }>(),
  ])
  const workIds = new Set([...rows.map((r) => r.ol_work_id).filter((id): id is string => !!id), ...dismissed.results.map((d) => d.ol_work_id)])
  const bookKeys = new Set(rows.map((r) => bookKey(r.title, r.authors_text)))
  return relatedElsewhere(source, results.flat(), { workIds, bookKeys }).map(({ book: c, reason }) => ({
    editionId: null,
    workId: c.workId,
    title: c.title,
    authors: c.authorNames.length ? [...new Set(c.authorNames)].join(', ') : null,
    coverUrl: c.coverId ? `https://covers.openlibrary.org/b/id/${c.coverId}-M.jpg` : null,
    reason,
    owned: false,
    myStatus: null,
  }))
}
