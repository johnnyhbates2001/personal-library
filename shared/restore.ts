/**
 * Restoring a Folio export. The app reads the file, checks it's a Folio export and
 * groups everything by book; then it sends the books a batch at a time, so each
 * request stays small. Restoring merges: nothing already in Folio is overwritten or
 * removed, so restoring the same file twice changes nothing the second time.
 */
import { EXPORT_FORMAT, type ExportBook, type FolioExportV1 } from './export'

export const MAX_RESTORE_BATCH = 25
/** The most a restore request may be; the app keeps each batch well under it. */
export const MAX_RESTORE_BYTES = 1_000_000

/** Splits the books into batches of at most MAX_RESTORE_BATCH, and about 400 KB each. */
export function restoreBatches(books: RestoreBook[]): RestoreBook[][] {
  const batches: RestoreBook[][] = []
  let current: RestoreBook[] = []
  let size = 0
  for (const book of books) {
    const bytes = JSON.stringify(book).length
    if (current.length && (current.length >= MAX_RESTORE_BATCH || size + bytes > 400_000)) {
      batches.push(current)
      current = []
      size = 0
    }
    current.push(book)
    size += bytes
  }
  if (current.length) batches.push(current)
  return batches
}

type Entry<K extends keyof FolioExportV1> = FolioExportV1[K] extends (infer T)[] | undefined ? Omit<T, 'book'> : never

/** One book and everything of yours about it. */
export interface RestoreBook {
  book: ExportBook
  copies: Entry<'library'>[]
  reading: Entry<'reading'> | null
  pastReads: Entry<'pastReads'>[]
  /** In your Up Next: books are sent in Up Next order first, so it comes back in order. */
  upNext: boolean
  wishlist: Entry<'wishlist'> | null
  loans: Entry<'loans'>[]
  borrowings: Entry<'borrowings'>[]
  tags: string[]
  sessions: Entry<'readingSessions'>[]
  notes: Entry<'notes'>[]
}

export interface RestoreRequest {
  books: RestoreBook[]
}

/** What one batch added. A file restored twice adds nothing the second time. */
export interface RestoreCounts {
  books: number
  /** Books Folio didn't know, recreated from the file. */
  created: number
  copies: number
  reading: number
  pastReads: number
  upNext: number
  wishlist: number
  loans: number
  borrowings: number
  tags: number
  sessions: number
  notes: number
}

export const emptyCounts = (): RestoreCounts => ({ books: 0, created: 0, copies: 0, reading: 0, pastReads: 0, upNext: 0, wishlist: 0, loans: 0, borrowings: 0, tags: 0, sessions: 0, notes: 0 })

export function addCounts(a: RestoreCounts, b: RestoreCounts): RestoreCounts {
  const sum = emptyCounts()
  for (const key of Object.keys(sum) as (keyof RestoreCounts)[]) sum[key] = a[key] + b[key]
  return sum
}

export interface RestorePlan {
  from: { username: string; displayName: string; exportedAt: string; household: string }
  books: RestoreBook[]
  totals: { books: number; copies: number; reads: number; wishlist: number; notes: number; sessions: number }
}

const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : [])

/** Reads an export file's text. Throws an Error with a message for people. */
export function planRestore(text: string): RestorePlan {
  let file: Partial<FolioExportV1>
  try {
    file = JSON.parse(text) as Partial<FolioExportV1>
  } catch {
    throw new Error('That file isn’t a Folio export (it isn’t JSON).')
  }
  if (!file || file.format !== EXPORT_FORMAT) throw new Error('That file isn’t a Folio export. Choose the .json file from You › Export.')
  if (file.version !== 1) throw new Error('This export is from a newer version of Folio. Update the app and try again.')

  const books = new Map<string, RestoreBook>()
  for (const b of list<ExportBook>(file.books)) {
    if (b && typeof b.ref === 'string' && typeof b.title === 'string' && b.title.trim()) {
      books.set(b.ref, { book: b, copies: [], reading: null, pastReads: [], upNext: false, wishlist: null, loans: [], borrowings: [], tags: [], sessions: [], notes: [] })
    }
  }
  const each = <T extends { book: string }>(entries: unknown, add: (book: RestoreBook, entry: Omit<T, 'book'>) => void) => {
    for (const entry of list<T>(entries)) {
      const book = entry && typeof entry.book === 'string' ? books.get(entry.book) : undefined
      if (book) {
        const { book: _ref, ...rest } = entry
        add(book, rest)
      }
    }
  }
  each<FolioExportV1['library'][number]>(file.library, (b, e) => b.copies.push(e))
  each<FolioExportV1['reading'][number]>(file.reading, (b, e) => (b.reading = e))
  each<NonNullable<FolioExportV1['pastReads']>[number]>(file.pastReads, (b, e) => b.pastReads.push(e))
  each<FolioExportV1['wishlist'][number]>(file.wishlist, (b, e) => (b.wishlist = e))
  each<FolioExportV1['loans'][number]>(file.loans, (b, e) => b.loans.push(e))
  each<NonNullable<FolioExportV1['borrowings']>[number]>(file.borrowings, (b, e) => b.borrowings.push(e))
  each<FolioExportV1['tags'][number]>(file.tags, (b, e) => (b.tags = list<string>(e.tags).filter((t) => typeof t === 'string')))
  each<FolioExportV1['readingSessions'][number]>(file.readingSessions, (b, e) => b.sessions.push(e))
  each<FolioExportV1['notes'][number]>(file.notes, (b, e) => b.notes.push(e))

  // Up Next first, in order; then everything else.
  const queued = list<FolioExportV1['upNext'][number]>(file.upNext)
    .filter((e) => e && books.has(e.book))
    .sort((a, b) => a.position - b.position)
    .map((e) => books.get(e.book)!)
  for (const b of queued) b.upNext = true
  const ordered = [...new Set([...queued, ...books.values()])]

  return {
    from: {
      username: file.user?.username ?? '',
      displayName: file.user?.displayName ?? '',
      exportedAt: file.exportedAt ?? '',
      household: file.household?.name ?? '',
    },
    books: ordered,
    totals: {
      books: ordered.length,
      copies: ordered.reduce((n, b) => n + b.copies.length, 0),
      reads: ordered.reduce((n, b) => n + (b.reading && b.reading.status !== 'unread' ? 1 : 0) + b.pastReads.length, 0),
      wishlist: ordered.filter((b) => b.wishlist).length,
      notes: ordered.reduce((n, b) => n + b.notes.length, 0),
      sessions: ordered.reduce((n, b) => n + b.sessions.length, 0),
    },
  }
}
