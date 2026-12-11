/**
 * An author's page: what the household has by them (owned, wished for or read),
 * where they're from, and their other books on Open Library.
 */
import type { AuthorBook, AuthorResponse, AuthorWork, ReadingStatus } from '../../shared/api'
import type { Env } from '../env'
import type { SessionUser } from '../db/users'
import { householdSeesBook } from '../db/library'
import { effective, YEAR_SQL } from '../db/editions'
import { cached } from '../lib/edgeCache'
import { notFound } from '../lib/http'
import { enforceRateLimit } from '../lib/rateLimit'
import { asArray, asRecord, getJson } from '../providers/http'
import { coverUrlFromId, olId } from '../providers/openLibrary'
import { providerContext } from './catalog'

const DAY_SECONDS = 24 * 60 * 60

export async function getAuthor(env: Env, user: SessionUser, authorId: string): Promise<AuthorResponse> {
  const author = await env.DB.prepare('SELECT id, name, ol_author_id, country_code, country_name FROM authors WHERE id = ?')
    .bind(authorId)
    .first<{ id: string; name: string; ol_author_id: string | null; country_code: string | null; country_name: string | null }>()
  if (!author) throw notFound('We couldn’t find that author.')

  const { results } = await env.DB.prepare(
    `SELECT e.id AS edition_id, ${effective('title')} AS title, ${effective('cover_url')} AS cover_url, ${YEAR_SQL} AS year, w.ol_work_id,
       EXISTS (SELECT 1 FROM library_items li WHERE li.household_id = ?1 AND li.edition_id = e.id) AS owned,
       (SELECT r.status FROM reading_states r WHERE r.user_id = ?2 AND r.edition_id = e.id) AS my_status,
       (SELECT json_group_array(r.user_id) FROM reading_states r JOIN users u ON u.id = r.user_id
          WHERE u.household_id = ?1 AND r.edition_id = e.id AND r.status = 'read') AS read_by,
       EXISTS (SELECT 1 FROM wishlist_items wi WHERE wi.user_id = ?2 AND wi.edition_id = e.id) AS on_my_wishlist
     FROM edition_authors ea
     JOIN editions e ON e.id = ea.edition_id
     LEFT JOIN works w ON w.id = e.work_id
     LEFT JOIN household_edition_overrides o ON o.household_id = ?1 AND o.edition_id = e.id
     WHERE ea.author_id = ?3 AND ${householdSeesBook('ea', '?1')}
     ORDER BY ${YEAR_SQL} IS NULL, ${YEAR_SQL}, title COLLATE NOCASE`,
  )
    .bind(user.householdId, user.id, author.id)
    .all<{ edition_id: string; title: string; cover_url: string | null; year: number | null; ol_work_id: string | null; owned: number; my_status: ReadingStatus | null; read_by: string; on_my_wishlist: number }>()
  // Only authors of books the household knows: never an arbitrary author id.
  if (!results.length) throw notFound('We couldn’t find that author.')

  const books: AuthorBook[] = results.map((r) => ({
    editionId: r.edition_id,
    title: r.title,
    coverUrl: r.cover_url,
    year: r.year,
    owned: r.owned === 1,
    myStatus: r.my_status ?? 'unread',
    readBy: JSON.parse(r.read_by) as string[],
    onMyWishlist: r.on_my_wishlist === 1,
  }))

  let works: AuthorWork[] | null = null
  if (author.ol_author_id) {
    await enforceRateLimit(env, `search:${user.id}`, 120, 10 * 60, 'That’s a lot of searches at once. Give it a minute and try again.')
    const all = await cached(`author-works/${author.ol_author_id}`, DAY_SECONDS, () => authorWorks(env, author.ol_author_id!)).catch(() => null)
    if (all) {
      const known = new Set(results.map((r) => r.ol_work_id).filter(Boolean))
      const { results: wished } = await env.DB.prepare(
        `SELECT DISTINCT w.ol_work_id FROM wishlist_items wi JOIN editions e ON e.id = wi.edition_id JOIN works w ON w.id = e.work_id
         WHERE wi.user_id = ? AND w.ol_work_id IS NOT NULL`,
      )
        .bind(user.id)
        .all<{ ol_work_id: string }>()
      const wishedWorks = new Set(wished.map((w) => w.ol_work_id))
      works = all.filter((w) => !known.has(w.workId)).map((w) => ({ ...w, onMyWishlist: wishedWorks.has(w.workId) }))
    }
  }

  return {
    id: author.id,
    name: author.name,
    country: author.country_code ? { code: author.country_code, name: author.country_name ?? author.country_code } : null,
    books,
    works,
  }
}

/** The author's best-known books on Open Library (most editions first), one per title. */
async function authorWorks(env: Env, olAuthorId: string): Promise<Omit<AuthorWork, 'onMyWishlist'>[]> {
  const params = new URLSearchParams({ author_key: olAuthorId, fields: 'key,title,first_publish_year,cover_i', sort: 'editions', limit: '40', lang: 'en' })
  const data = asRecord(await getJson(`https://openlibrary.org/search.json?${params}`, providerContext(env), 8000))
  const seen = new Set<string>()
  return asArray(data?.docs).flatMap((raw) => {
    const doc = asRecord(raw)
    const workId = olId(doc?.key, 'W')
    const title = typeof doc?.title === 'string' ? doc.title.trim() : ''
    const key = title.toLowerCase()
    if (!doc || !workId || !title || seen.has(key)) return []
    seen.add(key)
    return [{ workId, title, year: typeof doc.first_publish_year === 'number' ? doc.first_publish_year : null, coverUrl: coverUrlFromId(doc.cover_i, 'M') }]
  }).slice(0, 24)
}
