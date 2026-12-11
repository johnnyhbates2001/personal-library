import { NO_LOCATION, SPECIAL_TAGS, type SpecialCopy, type SpecialTag } from '../../shared/api'
import type {
  Copy,
  HouseholdPresence,
  LibraryBook,
  LibrarySort,
  ReaderState,
  ReadingStatus,
  StatusFilter,
} from '../../shared/api'
import type { SessionUser } from './users'
import { effective, PAGES_SQL, YEAR_SQL } from './editions'

interface CopyRow {
  id: string
  owner_user_id: string | null
  added_by_user_id: string | null
  added_at: number
  loan_id?: string | null
  borrower?: string | null
  lent_at?: number | null
  lent_by_user_id?: string | null
  loan_note?: string | null
  location?: string | null
  shelf_id?: string | null
  special_tags?: string | null
  special_note?: string | null
}

/** Tags stored as a comma-separated list; unknown ones (from a newer version) are skipped. */
export function toSpecial(tags: string | null, note: string | null): SpecialCopy | null {
  const list = (tags ?? '').split(',').filter((t): t is SpecialTag => (SPECIAL_TAGS as readonly string[]).includes(t))
  return list.length || note ? { tags: list, note } : null
}

const toCopy = (r: CopyRow): Copy => ({
  id: r.id,
  ownerUserId: r.owner_user_id,
  addedByUserId: r.added_by_user_id,
  addedAt: r.added_at,
  location: r.location ?? null,
  shelfId: r.shelf_id ?? null,
  special: toSpecial(r.special_tags ?? null, r.special_note ?? null),
  loan: r.loan_id ? { id: r.loan_id, borrower: r.borrower!, lentAt: r.lent_at!, lentByUserId: r.lent_by_user_id ?? null, note: r.loan_note ?? null } : null,
})

export async function listCopies(db: D1Database, householdId: string, editionId: string): Promise<Copy[]> {
  const { results } = await db
    .prepare(
      `SELECT li.id, li.owner_user_id, li.added_by_user_id, li.added_at, li.location, li.shelf_id, li.special_tags, li.special_note,
         l.id AS loan_id, l.borrower, l.lent_at, l.lent_by_user_id, l.note AS loan_note
       FROM library_items li
       LEFT JOIN loans l ON l.copy_id = li.id AND l.returned_at IS NULL
       WHERE li.household_id = ? AND li.edition_id = ? ORDER BY li.added_at`,
    )
    .bind(householdId, editionId)
    .all<CopyRow>()
  return results.map(toCopy)
}

export async function getCopy(db: D1Database, householdId: string, copyId: string) {
  return db
    .prepare('SELECT id, edition_id, owner_user_id, added_by_user_id, added_at, location, special_tags, special_note FROM library_items WHERE id = ? AND household_id = ?')
    .bind(copyId, householdId)
    .first<CopyRow & { edition_id: string }>()
}

export async function isInHouseholdLibrary(db: D1Database, householdId: string, editionId: string): Promise<boolean> {
  const row = await db.prepare('SELECT 1 AS yes FROM library_items WHERE household_id = ? AND edition_id = ? LIMIT 1').bind(householdId, editionId).first()
  return !!row
}

export async function listReaders(db: D1Database, householdId: string, editionId: string): Promise<ReaderState[]> {
  const { results } = await db
    .prepare(
      `SELECT r.user_id, r.status, r.started_at, r.finished_at, r.rating, r.progress_page FROM reading_states r
       JOIN users u ON u.id = r.user_id
       WHERE r.edition_id = ? AND u.household_id = ?`,
    )
    .bind(editionId, householdId)
    .all<{ user_id: string; status: ReadingStatus; started_at: number | null; finished_at: number | null; rating: number | null; progress_page: number | null }>()
  return results.map((r) => ({
    userId: r.user_id,
    status: r.status,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    rating: r.rating,
    progressPage: r.progress_page,
  }))
}

/** The household's tags on a book, A to Z. */
export async function listBookTags(db: D1Database, householdId: string, editionId: string): Promise<string[]> {
  const { results } = await db
    .prepare('SELECT tag FROM book_tags WHERE household_id = ? AND edition_id = ? ORDER BY tag COLLATE NOCASE')
    .bind(householdId, editionId)
    .all<{ tag: string }>()
  return results.map((r) => r.tag)
}

/**
 * SQL that is true when the household can still see book `t.edition_id`: someone
 * owns a copy, has it on their wishlist, or has it in their reading history. Tags
 * stay on a book that drops out of sight, and come back with it.
 */
export function householdSeesBook(t: string, householdParam: string): string {
  return `(EXISTS (SELECT 1 FROM library_items vli WHERE vli.household_id = ${householdParam} AND vli.edition_id = ${t}.edition_id)
    OR EXISTS (SELECT 1 FROM reading_states vr JOIN users vu ON vu.id = vr.user_id WHERE vu.household_id = ${householdParam} AND vr.edition_id = ${t}.edition_id)
    OR EXISTS (SELECT 1 FROM wishlist_items vw JOIN users vu ON vu.id = vw.user_id WHERE vu.household_id = ${householdParam} AND vw.edition_id = ${t}.edition_id)
    OR EXISTS (SELECT 1 FROM borrowings vb WHERE vb.household_id = ${householdParam} AND vb.edition_id = ${t}.edition_id))`
}

/** Household members who have the edition in a per-user list. */
export async function householdUserIdsWith(db: D1Database, table: 'up_next_entries' | 'wishlist_items', householdId: string, editionId: string) {
  const { results } = await db
    .prepare(`SELECT t.user_id FROM ${table} t JOIN users u ON u.id = t.user_id WHERE t.edition_id = ? AND u.household_id = ?`)
    .bind(editionId, householdId)
    .all<{ user_id: string }>()
  return results.map((r) => r.user_id)
}

export async function getHouseholdPresence(db: D1Database, user: SessionUser, editionId: string): Promise<HouseholdPresence> {
  const [copies, wishlistUserIds, mine] = await Promise.all([
    listCopies(db, user.householdId, editionId),
    householdUserIdsWith(db, 'wishlist_items', user.householdId, editionId),
    db.prepare('SELECT id FROM wishlist_items WHERE user_id = ? AND edition_id = ?').bind(user.id, editionId).first<{ id: string }>(),
  ])
  return { copies, wishlistUserIds, myWishlistItemId: mine?.id ?? null }
}

// ─── Library listing ─────────────────────────────────────────────────────────────

export interface LibraryQuery {
  search: string
  owner: { kind: 'all' } | { kind: 'ours' } | { kind: 'lent' } | { kind: 'user'; userId: string }
  status: StatusFilter
  /** A place (any case), or NO_LOCATION for copies with none. */
  location?: string | null
  /** Only books with a special copy. */
  special?: boolean
  /** Only books with this tag (any case). */
  tag?: string | null
  sort: LibrarySort
  offset: number
  limit: number
}

function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`)
}

/**
 * One row per edition the household owns. Filtering, searching, sorting and paging
 * all happen in SQL so large libraries stay fast.
 */
export async function queryLibrary(db: D1Database, user: SessionUser, query: LibraryQuery): Promise<{ books: LibraryBook[]; total: number }> {
  // ?1 household, ?2 me. Further parameters are appended in order.
  const params: unknown[] = [user.householdId, user.id]
  const param = (value: unknown) => {
    params.push(value)
    return `?${params.length}`
  }

  let having = ''
  if (query.owner.kind === 'ours') having = 'HAVING SUM(li.owner_user_id IS NULL) > 0'
  else if (query.owner.kind === 'user') having = `HAVING SUM(li.owner_user_id = ${param(query.owner.userId)}) > 0`
  else if (query.owner.kind === 'lent') having = 'HAVING SUM(EXISTS (SELECT 1 FROM loans l WHERE l.copy_id = li.id AND l.returned_at IS NULL)) > 0'
  if (query.location) {
    const where = query.location === NO_LOCATION ? 'li.location IS NULL' : `li.location = ${param(query.location)} COLLATE NOCASE`
    having = `${having ? `${having} AND` : 'HAVING'} SUM(${where}) > 0`
  }
  if (query.special) having = `${having ? `${having} AND` : 'HAVING'} SUM(li.special_tags IS NOT NULL OR li.special_note IS NOT NULL) > 0`

  const title = effective('title')
  const authors = effective('authors_text')
  const conditions: string[] = []
  if (query.search) {
    const like = param(`%${escapeLike(query.search)}%`)
    const digits = query.search.replace(/[\s-]/g, '')
    conditions.push(
      `(${title} LIKE ${like} ESCAPE '\\' OR ${authors} LIKE ${like} ESCAPE '\\'` +
        ` OR EXISTS (SELECT 1 FROM library_items sl WHERE sl.household_id = ?1 AND sl.edition_id = he.edition_id AND sl.location LIKE ${like} ESCAPE '\\')` +
        ` OR EXISTS (SELECT 1 FROM book_tags st WHERE st.household_id = ?1 AND st.edition_id = he.edition_id AND st.tag LIKE ${like} ESCAPE '\\')` +
        (/^\d{10,13}X?$/i.test(digits) ? ` OR e.isbn_13 = ${param(digits)} OR e.isbn_10 = ${param(digits.toUpperCase())}` : '') +
        ')',
    )
  }
  if (query.status === 'unread_by_all') {
    conditions.push(`NOT EXISTS (SELECT 1 FROM reading_states ur JOIN users uu ON uu.id = ur.user_id
      WHERE uu.household_id = ?1 AND ur.edition_id = he.edition_id AND ur.status <> 'unread')`)
  } else if (query.status === 'read_by_others') {
    conditions.push(`COALESCE(rs.status, 'unread') <> 'read' AND EXISTS (SELECT 1 FROM reading_states tr JOIN users tu ON tu.id = tr.user_id
      WHERE tu.household_id = ?1 AND tr.user_id <> ?2 AND tr.edition_id = he.edition_id AND tr.status = 'read')`)
  } else if (query.status !== 'all') {
    conditions.push(`COALESCE(rs.status, 'unread') = ${param(query.status)}`)
  }
  if (query.tag) conditions.push(`EXISTS (SELECT 1 FROM book_tags ft WHERE ft.household_id = ?1 AND ft.edition_id = he.edition_id AND ft.tag = ${param(query.tag)})`)
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''

  // Titles sort without a leading article: "The Hobbit" files under H.
  const titleSort = `LTRIM(CASE
      WHEN LOWER(${title}) LIKE 'the %' THEN SUBSTR(${title}, 5)
      WHEN LOWER(${title}) LIKE 'a %' THEN SUBSTR(${title}, 3)
      WHEN LOWER(${title}) LIKE 'an %' THEN SUBSTR(${title}, 4)
      ELSE ${title} END) COLLATE NOCASE`
  const authorSort = `COALESCE(CASE WHEN o.author_sort IS NULL THEN e.author_sort ELSE NULLIF(o.author_sort, '') END, '~')`
  const orderBy = {
    added: 'he.added_at DESC, he.edition_id',
    title: `${titleSort}, he.edition_id`,
    author: `${authorSort} COLLATE NOCASE, ${titleSort}, he.edition_id`,
    // Books in a series together, in series order; the rest after, by title.
    // Your highest-rated first; unrated books after, by title.
    rating: `rs.rating IS NULL, rs.rating DESC, ${titleSort}, he.edition_id`,
    // Oldest first; books with no known date at the end.
    year: `${YEAR_SQL} IS NULL, ${YEAR_SQL}, ${titleSort}, he.edition_id`,
    series: `${effective('series_name')} IS NULL, ${effective('series_name')} COLLATE NOCASE, CAST(${effective('series_number')} AS REAL), ${titleSort}, he.edition_id`,
  }[query.sort]

  const base = `
    WITH he AS (
      SELECT li.edition_id, MIN(li.added_at) AS added_at,
        json_group_array(json_object('id', li.id, 'ownerUserId', li.owner_user_id, 'location', li.location,
          'special', json(CASE WHEN li.special_tags IS NOT NULL OR li.special_note IS NOT NULL THEN 'true' ELSE 'false' END),
          'lentTo', (SELECT l.borrower FROM loans l WHERE l.copy_id = li.id AND l.returned_at IS NULL))) AS copies
      FROM library_items li
      WHERE li.household_id = ?1
      GROUP BY li.edition_id
      ${having}
    )
    SELECT %COLUMNS%
    FROM he
    JOIN editions e ON e.id = he.edition_id
    LEFT JOIN household_edition_overrides o ON o.household_id = ?1 AND o.edition_id = he.edition_id
    LEFT JOIN reading_states rs ON rs.user_id = ?2 AND rs.edition_id = he.edition_id
    ${where}`

  const columns = `
    he.edition_id, he.added_at, he.copies,
    ${title} AS title, ${authors} AS authors, ${effective('cover_url')} AS cover_url, e.isbn_13, ${PAGES_SQL} AS page_count,
    ${effective('series_name')} AS series, ${effective('series_number')} AS series_number,
    ${YEAR_SQL} AS year, rs.rating AS my_rating,
    (SELECT json_group_array(json_object('userId', r.user_id, 'status', r.status))
       FROM reading_states r JOIN users u ON u.id = r.user_id
       WHERE r.edition_id = he.edition_id AND u.household_id = ?1) AS readers,
    EXISTS (SELECT 1 FROM up_next_entries un WHERE un.user_id = ?2 AND un.edition_id = he.edition_id) AS in_up_next`

  const limit = param(query.limit)
  const offset = param(query.offset)
  const pageSql = `${base.replace('%COLUMNS%', columns)} ORDER BY ${orderBy} LIMIT ${limit} OFFSET ${offset}`
  const countSql = base.replace('%COLUMNS%', 'COUNT(*) AS total')
  const countParams = params.slice(0, params.length - 2)

  const [page, count] = await db.batch<Record<string, unknown>>([
    db.prepare(pageSql).bind(...params),
    db.prepare(countSql).bind(...countParams),
  ])

  const books = page.results.map(
    (r): LibraryBook => ({
      editionId: r.edition_id as string,
      title: r.title as string,
      authors: (r.authors as string | null) ?? null,
      coverUrl: (r.cover_url as string | null) ?? null,
      isbn13: (r.isbn_13 as string | null) ?? null,
      pageCount: (r.page_count as number | null) ?? null,
      series: (r.series as string | null) ?? null,
      seriesNumber: (r.series as string | null) ? ((r.series_number as string | null) ?? null) : null,
      year: (r.year as number | null) ?? null,
      myRating: (r.my_rating as number | null) ?? null,
      addedAt: r.added_at as number,
      copies: JSON.parse(r.copies as string),
      readers: JSON.parse(r.readers as string),
      inMyUpNext: r.in_up_next === 1,
    }),
  )
  return { books, total: (count.results[0]?.total as number) ?? 0 }
}

/** Tidies a place name: one space between words, at most 80 characters, empty = none. */
export function cleanLocation(value: string | null | undefined): string | null {
  const text = (value ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)
  return text || null
}

/** A tidied place, spelled the way the household already spells it
 *  ("living room" files with "Living room"). */
export async function householdPlace(db: D1Database, householdId: string, value: string | null | undefined): Promise<string | null> {
  const place = cleanLocation(value)
  if (!place) return null
  const known = await db
    .prepare('SELECT location FROM library_items WHERE household_id = ? AND location = ? COLLATE NOCASE LIMIT 1')
    .bind(householdId, place)
    .first<{ location: string }>()
  return known?.location ?? place
}
