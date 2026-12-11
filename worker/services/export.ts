import type { ReadingStatus } from '../../shared/api'
import { EXPORT_FORMAT, EXPORT_VERSION, type ExportBook, type FolioExportV1 } from '../../shared/export'
import type { Env } from '../env'
import { getHousehold, type SessionUser } from '../db/users'
import { EDITION_SELECT, toEditionView, type EditionRow, type OverrideColumns } from '../db/editions'
import { householdSeesBook, toSpecial } from '../db/library'

const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString())

/**
 * Everything that is the caller's own: their copies and the household's shared ones,
 * their reading statuses, Up Next and wishlist. A housemate's personal copies,
 * statuses and lists are not included.
 */
export async function buildExport(env: Env, user: SessionUser): Promise<FolioExportV1> {
  const db = env.DB
  const household = await getHousehold(db, user.householdId)
  const [copies, reading, upNext, wishlist, loans, tags, sessions, notes, pastReads, borrowings] = await db.batch<Record<string, unknown>>([
      db
        .prepare('SELECT edition_id, owner_user_id, added_at, location, special_tags, special_note FROM library_items WHERE household_id = ? AND (owner_user_id = ? OR owner_user_id IS NULL) ORDER BY added_at')
        .bind(user.householdId, user.id),
      db
        .prepare(
          // Your whole reading history, including books read but not owned.
          'SELECT r.edition_id, r.status, r.started_at, r.finished_at, r.rating, r.progress_page FROM reading_states r WHERE r.user_id = ?',
        )
        .bind(user.id),
      db.prepare('SELECT edition_id, position, added_at FROM up_next_entries WHERE user_id = ? ORDER BY position').bind(user.id),
      db.prepare('SELECT edition_id, added_at, any_edition FROM wishlist_items WHERE user_id = ? ORDER BY added_at').bind(user.id),
      db
        .prepare(
          `SELECT li.edition_id, l.borrower, l.lent_at, l.note FROM loans l JOIN library_items li ON li.id = l.copy_id
           WHERE l.household_id = ? AND l.returned_at IS NULL AND (li.owner_user_id = ? OR li.owner_user_id IS NULL) ORDER BY l.lent_at`,
        )
        .bind(user.householdId, user.id),
      db.prepare(`SELECT t.edition_id, t.tag FROM book_tags t WHERE t.household_id = ?1 AND ${householdSeesBook('t', '?1')} ORDER BY t.tag COLLATE NOCASE`).bind(user.householdId),
      db.prepare('SELECT edition_id, day, start_page, end_page, minutes FROM reading_sessions WHERE user_id = ? ORDER BY day, created_at').bind(user.id),
      db.prepare('SELECT edition_id, kind, body, page, created_at, updated_at FROM book_notes WHERE user_id = ? ORDER BY created_at').bind(user.id),
      db.prepare('SELECT edition_id, started_at, finished_at, rating FROM past_reads WHERE user_id = ? ORDER BY finished_at, created_at').bind(user.id),
      db.prepare('SELECT edition_id, lender, borrowed_at, due_on, returned_at, note FROM borrowings WHERE user_id = ? ORDER BY borrowed_at').bind(user.id),
  ])

  const editionIds = new Set<string>()
  for (const result of [copies, reading, upNext, wishlist, loans, sessions, notes, pastReads, borrowings]) for (const row of result.results) editionIds.add(row.edition_id as string)

  // Tags are the household's, so only those on books already in this export.
  const bookTags = new Map<string, string[]>()
  for (const r of tags.results) {
    const book = r.edition_id as string
    if (editionIds.has(book)) bookTags.set(book, [...(bookTags.get(book) ?? []), r.tag as string])
  }

  const books: ExportBook[] = []
  const ids = [...editionIds]
  // D1 limits bound parameters per statement, so look editions up in chunks.
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90)
    const { results } = await db
      .prepare(`${EDITION_SELECT} WHERE e.id IN (${chunk.map((_, j) => `?${j + 2}`).join(', ')})`)
      .bind(user.householdId, ...chunk)
      .all<EditionRow & OverrideColumns>()
    for (const row of results) {
      const { edition } = toEditionView(row)
      books.push({
        ref: edition.id,
        title: edition.title,
        subtitle: edition.subtitle,
        authors: edition.authors,
        publisher: edition.publisher,
        publishedDate: edition.publishedDate,
        pageCount: edition.pageCount,
        description: edition.description,
        language: edition.language,
        editionName: edition.editionName,
        coverUrl: edition.coverUrl,
        series: edition.series,
        seriesNumber: edition.seriesNumber,
        isbn13: edition.isbn13,
        isbn10: edition.isbn10,
        physicalFormat: edition.physicalFormat,
        source: edition.source,
        openLibraryEditionId: edition.openLibraryEditionId,
        openLibraryWorkId: edition.openLibraryWorkId,
        googleVolumeId: edition.googleVolumeId,
      })
    }
  }

  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    appVersion: env.APP_VERSION,
    user: { username: user.username, displayName: user.displayName },
    household: { name: household?.name ?? '' },
    books: books.sort((a, b) => a.title.localeCompare(b.title)),
    library: copies.results.map((r) => ({
      book: r.edition_id as string,
      ownership: r.owner_user_id === null ? ('ours' as const) : ('mine' as const),
      addedAt: iso(r.added_at as number)!,
      location: (r.location as string | null) ?? null,
      special: toSpecial((r.special_tags as string | null) ?? null, (r.special_note as string | null) ?? null),
    })),
    reading: reading.results.map((r) => ({
      book: r.edition_id as string,
      status: r.status as ReadingStatus,
      startedAt: iso(r.started_at as number | null),
      finishedAt: iso(r.finished_at as number | null),
      rating: (r.rating as number | null) ?? null,
      progressPage: (r.progress_page as number | null) ?? null,
    })),
    pastReads: pastReads.results.map((r) => ({
      book: r.edition_id as string,
      startedAt: iso(r.started_at as number | null),
      finishedAt: iso(r.finished_at as number | null),
      rating: (r.rating as number | null) ?? null,
    })),
    borrowings: borrowings.results.map((r) => ({
      book: r.edition_id as string,
      lender: r.lender as string,
      borrowedAt: iso(r.borrowed_at as number)!,
      dueOn: (r.due_on as string | null) ?? null,
      returnedAt: iso(r.returned_at as number | null),
      note: (r.note as string | null) ?? null,
    })),
    upNext: upNext.results.map((r, index) => ({ book: r.edition_id as string, position: index + 1, addedAt: iso(r.added_at as number)! })),
    wishlist: wishlist.results.map((r) => ({ book: r.edition_id as string, addedAt: iso(r.added_at as number)!, anyEdition: r.any_edition === 1 })),
    tags: [...bookTags].map(([book, names]) => ({ book, tags: names })),
    readingSessions: sessions.results.map((r) => ({
      book: r.edition_id as string,
      day: r.day as string,
      startPage: (r.start_page as number | null) ?? null,
      endPage: r.end_page as number,
      minutes: (r.minutes as number | null) ?? null,
    })),
    notes: notes.results.map((r) => ({
      book: r.edition_id as string,
      kind: r.kind as 'note' | 'quote',
      text: r.body as string,
      page: (r.page as number | null) ?? null,
      createdAt: iso(r.created_at as number)!,
      updatedAt: iso(r.updated_at as number)!,
    })),
    loans: loans.results.map((r) => ({ book: r.edition_id as string, borrower: r.borrower as string, lentAt: iso(r.lent_at as number)!, note: (r.note as string | null) ?? null })),
  }
}
