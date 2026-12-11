import { MAX_IMPORT_BATCH, type ImportBook, type ImportResponse } from '../../shared/importCsv'
import { parseIsbn } from '../../shared/isbn'
import { withAuth } from '../lib/auth'
import { badRequest, json, readJsonObject } from '../lib/http'
import { asRecord } from '../providers/http'
import { importBooks } from '../services/import'
import { maybeEnrich } from '../services/series'

const STATUSES = new Set(['read', 'reading', 'to-read', 'paused', 'did_not_finish'])

const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim().slice(0, max) : null)
const int = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null)

/** The app sends what it parsed, but it's still checked here, field by field. */
function readBook(raw: unknown, i: number): ImportBook {
  const b = asRecord(raw)
  const title = text(b?.title, 500)
  if (!b || !title) throw badRequest(`Book ${i + 1} has no title.`)
  if (typeof b.status !== 'string' || !STATUSES.has(b.status)) throw badRequest(`Book ${i + 1} needs a status of read, reading, to-read, paused or did_not_finish.`)
  const isbn = typeof b.isbn13 === 'string' ? parseIsbn(b.isbn13) : null
  const day = typeof b.finishedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.finishedAt) && !Number.isNaN(Date.parse(b.finishedAt)) ? b.finishedAt : null
  return {
    title,
    authors: text(b.authors, 500),
    isbn13: isbn?.ok ? isbn.isbn13 : null,
    status: b.status as ImportBook['status'],
    rating: int(b.rating, 1, 5),
    finishedAt: day && Date.parse(day) <= Date.now() + 86_400_000 ? day : null,
    owned: b.owned === true,
    pageCount: int(b.pageCount, 1, 50_000),
    publisher: text(b.publisher, 300),
    year: int(b.year, 1, 3000),
    series: text(b.series, 200),
    seriesNumber: text(b.series, 200) && typeof b.seriesNumber === 'string' && /^\d{1,4}(\.\d{1,2})?$/.test(b.seriesNumber) ? b.seriesNumber : null,
    readCount: int(b.readCount, 0, 100),
  }
}

export const handleImport = withAuth(async ({ request, env, ctx, user }) => {
  const body = await readJsonObject(request)
  if (!Array.isArray(body.books) || body.books.length === 0 || body.books.length > MAX_IMPORT_BATCH) {
    throw badRequest(`Send between 1 and ${MAX_IMPORT_BATCH} books at a time.`)
  }
  const books = body.books.map(readBook)
  const response: ImportResponse = { results: await importBooks(env, user, books, body.addOwned === true) }
  await maybeEnrich(env, ctx)
  return json(response)
})
