/**
 * Folio export format, version 1. Documented in docs/export-format.md.
 *
 * Self-contained: every book referenced anywhere is listed once in `books` with its
 * identifiers and full details (household corrections applied), so a future import
 * can match it to an existing edition (ISBN-13, then Open Library id, then Google
 * id) or recreate it.
 */
import type { EditableEditionFields, ReadingStatus, SpecialCopy } from './api'

export const EXPORT_FORMAT = 'folio-export'
export const EXPORT_VERSION = 1

export interface ExportBook extends EditableEditionFields {
  /** Stable within this file; Folio's edition id. */
  ref: string
  isbn13: string | null
  isbn10: string | null
  physicalFormat: string | null
  source: 'openlibrary' | 'google' | 'manual'
  openLibraryEditionId: string | null
  openLibraryWorkId: string | null
  googleVolumeId: string | null
}

export interface FolioExportV1 {
  format: typeof EXPORT_FORMAT
  version: typeof EXPORT_VERSION
  exportedAt: string
  appVersion: string
  user: { username: string; displayName: string }
  household: { name: string }
  books: ExportBook[]
  /** Copies you own, and copies shared by the household ("ours"). */
  library: { book: string; ownership: 'mine' | 'ours'; addedAt: string; location: string | null; special: SpecialCopy | null }[]
  /** Your reading history: every book with a status or rating, owned or not. */
  reading: { book: string; status: ReadingStatus; startedAt: string | null; finishedAt: string | null; rating: number | null; progressPage: number | null }[]
  /** Your earlier reads of books you've read more than once (the latest read is in `reading`). Added in 1.14. */
  pastReads?: { book: string; startedAt: string | null; finishedAt: string | null; rating: number | null }[]
  /** Your Up Next, in order (position 1 = read next). */
  upNext: { book: string; position: number; addedAt: string }[]
  wishlist: { book: string; addedAt: string; anyEdition: boolean }[]
  /** Books you've borrowed from a library or a friend, given back or not. Added in 1.15. */
  borrowings?: { book: string; lender: string; borrowedAt: string; dueOn: string | null; returnedAt: string | null; note: string | null }[]
  /** Your own and shared copies currently lent out. */
  loans: { book: string; borrower: string; lentAt: string; note: string | null }[]
  /** The household's tags on the books in this export. */
  tags: { book: string; tags: string[] }[]
  /** Your reading sessions, oldest day first. */
  readingSessions: { book: string; day: string; startPage: number | null; endPage: number; minutes: number | null }[]
  /** Your own notes and quotes, oldest first. */
  notes: { book: string; kind: 'note' | 'quote'; text: string; page: number | null; createdAt: string; updatedAt: string }[]
}
