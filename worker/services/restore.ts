/**
 * Restores books from a Folio export, merging into what's already here (see
 * shared/restore.ts). Each book is matched to an edition Folio knows (its Folio id, then ISBN-13, then
 * Open Library id, then Google id, then a hand-made book with the same title and
 * authors) or recreated from the file's details, with no network calls. Then each
 * thing of yours is added only if it isn't there already:
 *
 * - copies: one per owner ("mine" or "ours"), with place and special-copy details
 * - reading: only when you have no status for the book (or it's still unread)
 * - earlier reads, sessions and notes: unless the same one is already there
 * - Up Next, wishlist, tags and loans: unless already there
 */
import type { ReadingStatus } from '../../shared/api'
import type { ExportBook } from '../../shared/export'
import { parseIsbn } from '../../shared/isbn'
import { emptyCounts, type RestoreBook, type RestoreCounts } from '../../shared/restore'
import type { Env } from '../env'
import type { SessionUser } from '../db/users'
import { findEditionIdBy, saveEdition } from '../db/editions'
import { newId } from '../lib/ids'
import { appendCopyStatement, shelfLabelled } from './bookshelves'

const ms = (iso: string | null | undefined) => {
  if (!iso) return null
  const t = Date.parse(iso)
  return Number.isNaN(t) ? null : t
}

async function matchOrCreate(env: Env, user: SessionUser, b: ExportBook): Promise<{ id: string; created: boolean }> {
  if (b.ref) {
    const same = await env.DB.prepare('SELECT id FROM editions WHERE id = ?').bind(b.ref).first<{ id: string }>()
    if (same) return { id: same.id, created: false }
  }
  const isbn = b.isbn13 ? parseIsbn(b.isbn13) : null
  const isbn13 = isbn?.ok ? isbn.isbn13 : null
  const known = await findEditionIdBy(env.DB, { isbn13, openLibraryEditionId: b.openLibraryEditionId, googleVolumeId: b.googleVolumeId })
  if (known) return { id: known, created: false }
  if (!isbn13 && !b.openLibraryEditionId && !b.googleVolumeId) {
    const manual = await env.DB.prepare(
      `SELECT id FROM editions WHERE source = 'manual' AND isbn_13 IS NULL AND lower(title) = lower(?1)
         AND IFNULL(lower(authors_text), '') = IFNULL(lower(?2), '') LIMIT 1`,
    )
      .bind(b.title, b.authors)
      .first<{ id: string }>()
    if (manual) return { id: manual.id, created: false }
  }
  const id = await saveEdition(env.DB, {
    source: b.source,
    createdByUserId: b.source === 'manual' ? user.id : null,
    isbn13,
    isbn10: isbn?.ok ? isbn.isbn10 : null,
    title: b.title,
    subtitle: b.subtitle,
    authors: (b.authors ?? '')
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean)
      .map((name) => ({ name, openLibraryId: null })),
    publisher: b.publisher,
    publishedDate: b.publishedDate,
    pageCount: b.pageCount,
    description: b.description,
    language: b.language,
    editionName: b.editionName,
    physicalFormat: b.physicalFormat,
    coverUrl: b.coverUrl,
    openLibraryEditionId: b.openLibraryEditionId,
    openLibraryWorkId: b.openLibraryWorkId,
    workTitle: null,
    googleVolumeId: b.googleVolumeId,
    series: b.series,
    seriesNumber: b.seriesNumber,
  })
  return { id, created: true }
}

const changed = (r: D1Result | undefined) => (r?.meta.changes ?? 0) > 0 ? 1 : 0

export async function restoreBooks(env: Env, user: SessionUser, books: RestoreBook[]): Promise<RestoreCounts> {
  const db = env.DB
  const counts = emptyCounts()
  const now = Date.now()
  for (const entry of books) {
    const { id: editionId, created } = await matchOrCreate(env, user, entry.book)
    counts.books++
    if (created) counts.created++

    // Copies first (Up Next and loans need the book on the shelf).
    const copyResults = !entry.copies.length ? [] : await db.batch(
      entry.copies.map((c) =>
        db
          .prepare(
            `INSERT OR IGNORE INTO library_items (id, household_id, edition_id, owner_user_id, added_by_user_id, added_at, updated_at, location, special_tags, special_note)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(newId(), user.householdId, editionId, c.ownership === 'mine' ? user.id : null, user.id, ms(c.addedAt) ?? now, now, c.location, c.special?.tags.join(',') || null, c.special?.note ?? null),
      ),
    )
    counts.copies += copyResults.reduce((n, r) => n + changed(r), 0)
    // A place that's a shelf's label puts the copy on that shelf.
    for (const [i, c] of entry.copies.entries()) {
      if (!changed(copyResults[i]) || !c.location) continue
      const shelfId = await shelfLabelled(env, user, c.location)
      if (!shelfId) continue
      const copy = await db
        .prepare('SELECT id FROM library_items WHERE household_id = ? AND edition_id = ? AND owner_user_id IS ?')
        .bind(user.householdId, editionId, c.ownership === 'mine' ? user.id : null)
        .first<{ id: string }>()
      if (copy) await appendCopyStatement(db, shelfId, copy.id).run()
    }

    const statements: [keyof RestoreCounts, D1PreparedStatement][] = []
    const r = entry.reading
    // An unread, unrated book says nothing about your reading.
    if (r && (r.status !== 'unread' || r.rating !== null)) {
      const status: ReadingStatus = r.status
      const ended = status === 'read' || status === 'did_not_finish'
      statements.push([
        'reading',
        db
          .prepare(
            `INSERT INTO reading_states (user_id, edition_id, status, started_at, finished_at, rating, progress_page, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT (user_id, edition_id) DO UPDATE SET status = ?3, started_at = ?4, finished_at = ?5, rating = COALESCE(reading_states.rating, ?6), progress_page = ?7, updated_at = ?8
             WHERE reading_states.status = 'unread' AND (?3 <> 'unread' OR reading_states.rating IS NULL AND ?6 IS NOT NULL)`,
          )
          .bind(user.id, editionId, status, status === 'unread' ? null : ms(r.startedAt), ended ? ms(r.finishedAt) : null, r.rating, ended || status === 'unread' ? null : r.progressPage, now),
      ])
    }
    for (const p of entry.pastReads) {
      const [started, finished] = [ms(p.startedAt), ms(p.finishedAt)]
      statements.push([
        'pastReads',
        db
          .prepare(
            `INSERT INTO past_reads (id, user_id, edition_id, started_at, finished_at, rating, created_at)
             SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
             WHERE NOT EXISTS (SELECT 1 FROM past_reads WHERE user_id = ?2 AND edition_id = ?3 AND finished_at IS ?5 AND started_at IS ?4)`,
          )
          .bind(newId(), user.id, editionId, started !== null && finished !== null && started > finished ? null : started, finished, p.rating, now),
      ])
    }
    if (entry.wishlist) {
      statements.push([
        'wishlist',
        db
          .prepare('INSERT OR IGNORE INTO wishlist_items (id, user_id, edition_id, added_at, any_edition) VALUES (?, ?, ?, ?, ?)')
          .bind(newId(), user.id, editionId, ms(entry.wishlist.addedAt) ?? now, entry.wishlist.anyEdition ? 1 : 0),
      ])
    }
    for (const tag of entry.tags) {
      statements.push(['tags', db.prepare('INSERT OR IGNORE INTO book_tags (household_id, edition_id, tag, added_at) VALUES (?, ?, ?, ?)').bind(user.householdId, editionId, tag, now)])
    }
    for (const s of entry.sessions) {
      statements.push([
        'sessions',
        db
          .prepare(
            'INSERT OR IGNORE INTO reading_sessions (id, user_id, edition_id, day, start_page, end_page, minutes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          )
          .bind(newId(), user.id, editionId, s.day, s.startPage, s.endPage, s.minutes, now, now),
      ])
    }
    for (const n of entry.notes) {
      statements.push([
        'notes',
        db
          .prepare(
            `INSERT INTO book_notes (id, user_id, edition_id, kind, body, page, created_at, updated_at)
             SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
             WHERE NOT EXISTS (SELECT 1 FROM book_notes WHERE user_id = ?2 AND edition_id = ?3 AND body = ?5)`,
          )
          .bind(newId(), user.id, editionId, n.kind, n.text, n.page, ms(n.createdAt) ?? now, ms(n.updatedAt) ?? now),
      ])
    }
    for (const b of entry.borrowings) {
      // OR IGNORE: you can only have one open borrowing of a book.
      statements.push([
        'borrowings',
        db
          .prepare(
            `INSERT OR IGNORE INTO borrowings (id, household_id, user_id, edition_id, lender, borrowed_at, due_on, returned_at, note, created_at, updated_at)
             SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10
             WHERE NOT EXISTS (SELECT 1 FROM borrowings WHERE user_id = ?3 AND edition_id = ?4 AND borrowed_at = ?6)`,
          )
          .bind(newId(), user.householdId, user.id, editionId, b.lender, ms(b.borrowedAt) ?? now, b.dueOn, ms(b.returnedAt), b.note, now),
      ])
    }
    // Only books on the shelf can be in Up Next or lent out.
    const onShelf = await db.prepare('SELECT 1 AS ok FROM library_items WHERE household_id = ? AND edition_id = ? LIMIT 1').bind(user.householdId, editionId).first()
    if (onShelf && entry.upNext) {
      statements.push([
        'upNext',
        db
          .prepare(
            `INSERT OR IGNORE INTO up_next_entries (user_id, edition_id, position, added_at)
             SELECT ?1, ?2, COALESCE((SELECT MAX(position) FROM up_next_entries WHERE user_id = ?1), 0) + 1, ?3
             WHERE NOT EXISTS (SELECT 1 FROM reading_states WHERE user_id = ?1 AND edition_id = ?2 AND status IN ('read', 'did_not_finish'))`,
          )
          .bind(user.id, editionId, now),
      ])
    }
    for (const l of onShelf ? entry.loans : []) {
      // Lent from your own or the shared copy, whichever has no open loan.
      statements.push([
        'loans',
        db
          .prepare(
            `INSERT INTO loans (id, household_id, copy_id, borrower, lent_at, lent_by_user_id, note, created_at)
             SELECT ?1, ?2, li.id, ?3, ?4, ?5, ?6, ?7 FROM library_items li
             WHERE li.household_id = ?2 AND li.edition_id = ?8 AND (li.owner_user_id = ?5 OR li.owner_user_id IS NULL)
               AND NOT EXISTS (SELECT 1 FROM loans x JOIN library_items xi ON xi.id = x.copy_id WHERE xi.household_id = ?2 AND xi.edition_id = ?8 AND x.returned_at IS NULL)
             ORDER BY li.owner_user_id IS NULL LIMIT 1`,
          )
          .bind(newId(), user.householdId, l.borrower, ms(l.lentAt) ?? now, user.id, l.note, now, editionId),
      ])
    }
    for (let i = 0; i < statements.length; i += 100) {
      const chunk = statements.slice(i, i + 100)
      const results = await db.batch(chunk.map(([, s]) => s))
      chunk.forEach(([key], j) => (counts[key] += changed(results[j])))
    }
  }
  return counts
}
