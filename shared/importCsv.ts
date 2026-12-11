/**
 * Reads a Goodreads or StoryGraph library export (CSV) into one simple shape. This
 * runs in the app, so the file never leaves the phone whole: only the fields Folio
 * keeps are sent, a few books at a time.
 */
import { parseIsbn } from './isbn'

export type ImportStatus = 'read' | 'reading' | 'to-read' | 'paused' | 'did_not_finish'

export interface ImportBook {
  title: string
  authors: string | null
  isbn13: string | null
  status: ImportStatus
  /** 1–5 stars, or null. */
  rating: number | null
  /** The day it was finished (or given up), YYYY-MM-DD. */
  finishedAt: string | null
  /** Marked as owned in the other app. */
  owned: boolean
  pageCount: number | null
  publisher: string | null
  year: number | null
  /** From the title, e.g. "(Mistborn, #1)" on Goodreads. */
  series: string | null
  seriesNumber: string | null
  /** How many times it's been read ("Read Count"), when the export says. Added in 1.15. */
  readCount?: number | null
}

export type ImportSource = 'goodreads' | 'storygraph'

export interface ParsedImport {
  source: ImportSource
  books: ImportBook[]
  /** Rows left out: custom shelves, or no title. */
  skipped: number
}

export const MAX_IMPORT_BATCH = 20

/** RFC 4180 CSV: quoted fields may hold commas, doubled quotes and line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else field += c
  }
  if (field !== '' || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''))
}

const clean = (value: string | undefined) => {
  const text = (value ?? '').replace(/\s+/g, ' ').trim()
  return text || null
}

/** Goodreads wraps ISBNs as ="0261102214" so spreadsheets keep the leading zero. */
function isbnFrom(...values: (string | undefined)[]): string | null {
  for (const value of values) {
    const raw = (value ?? '').replace(/^="?|"$/g, '').trim()
    if (!raw) continue
    const parsed = parseIsbn(raw)
    if (parsed.ok) return parsed.isbn13
  }
  return null
}

/** "2023/05/14" or "2023-05-14" (other apps' formats) to "2023-05-14". */
function dateFrom(value: string | undefined): string | null {
  const m = (value ?? '').trim().match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/)
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  if (y < 1900 || mo < 1 || mo > 12 || d < 1 || d > 31) return null
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** StoryGraph allows quarter stars; Folio keeps whole ones. 0 means unrated. */
function ratingFrom(value: string | undefined): number | null {
  const n = Number((value ?? '').trim())
  if (!Number.isFinite(n) || n <= 0) return null
  return Math.min(5, Math.max(1, Math.round(n)))
}

function numberFrom(value: string | undefined, min: number, max: number): number | null {
  const n = Number((value ?? '').trim())
  return Number.isInteger(n) && n >= min && n <= max ? n : null
}

/** "Mistborn: The Final Empire (Mistborn, #1)": Goodreads puts the series in the title. */
export function splitSeries(raw: string): { title: string; series: string | null; seriesNumber: string | null } {
  const m = raw.match(/^(.*?)\s*\(([^()]*?)[,;]?\s*#\s*(\d{1,4}(?:\.\d{1,2})?)[^()]*\)\s*$/)
  if (!m || !m[1].trim()) return { title: raw, series: null, seriesNumber: null }
  return { title: m[1].trim(), series: m[2].trim().slice(0, 200) || null, seriesNumber: m[2].trim() ? m[3] : null }
}

function joinNames(...lists: (string | undefined)[]): string | null {
  const names = lists
    .flatMap((l) => (l ?? '').split(','))
    .map((n) => n.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  return names.length ? [...new Set(names)].slice(0, 6).join(', ') : null
}

// Goodreads has no did-not-finish shelf of its own, so the usual names people give one count.
const GOODREADS_STATUS: Record<string, ImportStatus> = {
  read: 'read',
  'currently-reading': 'reading',
  'to-read': 'to-read',
  'did-not-finish': 'did_not_finish',
  dnf: 'did_not_finish',
  abandoned: 'did_not_finish',
  paused: 'paused',
  'on-hold': 'paused',
}
const STORYGRAPH_STATUS: Record<string, ImportStatus> = {
  read: 'read',
  'currently-reading': 'reading',
  'to-read': 'to-read',
  'did-not-finish': 'did_not_finish',
  paused: 'paused',
}

export function parseImport(text: string): ParsedImport {
  const rows = parseCsv(text)
  const header = (rows[0] ?? []).map((h) => h.trim())
  const col = (name: string) => header.indexOf(name)
  const isGoodreads = col('Exclusive Shelf') >= 0 && col('Title') >= 0
  const isStoryGraph = col('Read Status') >= 0 && col('Title') >= 0
  if (!isGoodreads && !isStoryGraph) {
    throw new Error('That doesn’t look like a Goodreads or StoryGraph export. Choose the .csv file they email or download for you.')
  }

  const books: ImportBook[] = []
  let skipped = 0
  for (const cells of rows.slice(1)) {
    const get = (name: string) => {
      const i = col(name)
      return i >= 0 ? cells[i] : undefined
    }
    const rawTitle = clean(get('Title'))
    const status = isGoodreads
      ? GOODREADS_STATUS[(get('Exclusive Shelf') ?? '').trim().toLowerCase()]
      : STORYGRAPH_STATUS[(get('Read Status') ?? '').trim().toLowerCase()]
    if (!rawTitle || !status) {
      skipped++
      continue
    }
    const { title: bare, series, seriesNumber } = splitSeries(rawTitle)
    const title = bare.slice(0, 500)
    if (isGoodreads) {
      books.push({
        title,
        authors: joinNames(get('Author'), get('Additional Authors')),
        isbn13: isbnFrom(get('ISBN13'), get('ISBN')),
        status,
        rating: ratingFrom(get('My Rating')),
        finishedAt: status === 'read' || status === 'did_not_finish' ? dateFrom(get('Date Read')) : null,
        owned: (numberFrom(get('Owned Copies'), 0, 1000) ?? 0) > 0,
        pageCount: numberFrom(get('Number of Pages'), 1, 50_000),
        publisher: clean(get('Publisher'))?.slice(0, 300) ?? null,
        year: numberFrom(get('Original Publication Year'), 1, 3000) ?? numberFrom(get('Year Published'), 1, 3000),
        series,
        seriesNumber,
        readCount: numberFrom(get('Read Count'), 0, 100),
      })
    } else {
      books.push({
        title,
        authors: joinNames(get('Authors')),
        isbn13: isbnFrom(get('ISBN/UID')),
        status,
        rating: ratingFrom(get('Star Rating')),
        finishedAt: status === 'read' || status === 'did_not_finish' ? dateFrom(get('Last Date Read')) : null,
        owned: /^(yes|true)$/i.test((get('Owned?') ?? '').trim()),
        pageCount: null,
        publisher: null,
        year: null,
        series,
        seriesNumber,
        readCount: numberFrom(get('Read Count'), 0, 100),
      })
    }
  }
  return { source: isGoodreads ? 'goodreads' : 'storygraph', books, skipped }
}

// ─── The API ─────────────────────────────────────────────────────────────────────

export interface ImportRequest {
  books: ImportBook[]
  /** Put books marked as owned on the shelf as yours (if the household has no copy). */
  addOwned: boolean
}

export type ImportOutcome =
  /** Added to your reading history (and shelf, if owned). */
  | 'added'
  /** Folio already had it: filled in what was missing. */
  | 'updated'
  /** On your wishlist now. */
  | 'wishlisted'
  /** Nothing new to add. */
  | 'unchanged'
  | 'failed'

export interface ImportResult {
  outcome: ImportOutcome
  title: string
  editionId: string | null
  /** How the book was found: by ISBN, by title and author, or entered as-is. */
  match: 'isbn' | 'search' | 'manual' | null
  /** Whether a copy was added to the shelf. */
  shelved: boolean
}

export interface ImportResponse {
  results: ImportResult[]
}
