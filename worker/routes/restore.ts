import { MAX_NOTE_LENGTH, READING_STATUSES, SPECIAL_TAGS, type EditableEditionFields, type ReadingStatus, type SpecialTag } from '../../shared/api'
import type { ExportBook } from '../../shared/export'
import { MAX_RESTORE_BATCH, MAX_RESTORE_BYTES, type RestoreBook } from '../../shared/restore'
import { withAuth } from '../lib/auth'
import { badRequest, json, readJsonObject } from '../lib/http'
import { asRecord } from '../providers/http'
import { cleanLocation } from '../db/library'
import { cleanTag } from '../services/tags'
import { restoreBooks } from '../services/restore'
import { maybeEnrich } from '../services/series'
import { parseEditableFields } from './library'

/*
 * The file came from Folio, but it's still checked field by field here. A value
 * that doesn't fit is dropped (or the entry skipped), rather than failing the whole
 * restore: an export from an older version, or one edited by hand, still restores.
 */

const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim().slice(0, max) : null)
const int = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null)
const iso = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) && Date.parse(v) >= Date.UTC(1900, 0, 1) && Date.parse(v) <= Date.now() + 86_400_000 ? v : null)
const items = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max).map(asRecord).filter((x): x is Record<string, unknown> => !!x) : [])
const DAY = /^\d{4}-\d{2}-\d{2}$/

const EDITABLE: (keyof EditableEditionFields)[] = ['title', 'subtitle', 'authors', 'publisher', 'publishedDate', 'pageCount', 'description', 'language', 'editionName', 'coverUrl', 'series', 'seriesNumber']

function readBook(raw: unknown, i: number): ExportBook {
  const b = asRecord(raw)
  const title = text(b?.title, 500)
  if (!b || !title) throw badRequest(`Book ${i + 1} has no title.`)
  const fields: Partial<EditableEditionFields> = {}
  for (const key of EDITABLE) {
    try {
      Object.assign(fields, parseEditableFields({ [key]: b[key] ?? null }))
    } catch {
      // Doesn't fit (e.g. not a web link): leave it out.
    }
  }
  const source = b.source === 'openlibrary' || b.source === 'google' ? b.source : 'manual'
  return {
    // Folio's own edition id: restoring into the same Folio finds the very same book.
    ref: typeof b.ref === 'string' && /^[\w-]{1,64}$/.test(b.ref) ? b.ref : '',
    title,
    subtitle: fields.subtitle ?? null,
    authors: fields.authors ?? null,
    publisher: fields.publisher ?? null,
    publishedDate: fields.publishedDate ?? null,
    pageCount: fields.pageCount ?? null,
    description: fields.description ?? null,
    language: fields.language ?? null,
    editionName: fields.editionName ?? null,
    coverUrl: fields.coverUrl ?? null,
    series: fields.series ?? null,
    seriesNumber: fields.series ? (fields.seriesNumber ?? null) : null,
    isbn13: text(b.isbn13, 20),
    isbn10: text(b.isbn10, 20),
    physicalFormat: text(b.physicalFormat, 100),
    source,
    openLibraryEditionId: typeof b.openLibraryEditionId === 'string' && /^OL\d+M$/.test(b.openLibraryEditionId) ? b.openLibraryEditionId : null,
    openLibraryWorkId: typeof b.openLibraryWorkId === 'string' && /^OL\d+W$/.test(b.openLibraryWorkId) ? b.openLibraryWorkId : null,
    googleVolumeId: typeof b.googleVolumeId === 'string' && /^[\w-]{4,40}$/.test(b.googleVolumeId) ? b.googleVolumeId : null,
  }
}

function readEntry(raw: unknown, i: number): RestoreBook {
  const e = asRecord(raw)
  if (!e) throw badRequest(`Book ${i + 1} isn’t readable.`)
  const reading = asRecord(e.reading)
  const status = reading && (READING_STATUSES as readonly unknown[]).includes(reading.status) ? (reading.status as ReadingStatus) : null
  const wish = asRecord(e.wishlist)
  return {
    book: readBook(e.book, i),
    copies: items(e.copies, 4)
      .filter((c) => c.ownership === 'mine' || c.ownership === 'ours')
      .map((c) => {
        const special = asRecord(c.special)
        const tags = Array.isArray(special?.tags) ? SPECIAL_TAGS.filter((t) => (special.tags as unknown[]).includes(t)) : []
        const note = text(special?.note, 300)
        return {
          ownership: c.ownership as 'mine' | 'ours',
          addedAt: iso(c.addedAt) ?? new Date().toISOString(),
          location: cleanLocation(text(c.location, 200)),
          special: tags.length || note ? { tags: tags as SpecialTag[], note } : null,
        }
      }),
    reading:
      reading && status
        ? {
            status,
            startedAt: iso(reading.startedAt),
            finishedAt: iso(reading.finishedAt),
            rating: int(reading.rating, 1, 5),
            progressPage: int(reading.progressPage, 0, 50_000),
          }
        : null,
    pastReads: items(e.pastReads, 50).map((p) => ({ startedAt: iso(p.startedAt), finishedAt: iso(p.finishedAt), rating: int(p.rating, 1, 5) })),
    upNext: e.upNext === true,
    wishlist: wish ? { addedAt: iso(wish.addedAt) ?? new Date().toISOString(), anyEdition: wish.anyEdition === true } : null,
    loans: items(e.loans, 4)
      .map((l) => ({ borrower: text(l.borrower, 80) ?? '', lentAt: iso(l.lentAt) ?? new Date().toISOString(), note: text(l.note, 300) }))
      .filter((l) => l.borrower),
    borrowings: items(e.borrowings, 20)
      .map((b) => ({
        lender: text(b.lender, 80) ?? '',
        borrowedAt: iso(b.borrowedAt) ?? new Date().toISOString(),
        dueOn: typeof b.dueOn === 'string' && DAY.test(b.dueOn) ? b.dueOn : null,
        returnedAt: iso(b.returnedAt),
        note: text(b.note, 300),
      }))
      .filter((b) => b.lender),
    tags: [...new Set((Array.isArray(e.tags) ? e.tags.slice(0, 12) : []).map((t) => (typeof t === 'string' ? cleanTag(t) : null)).filter((t): t is string => !!t))],
    sessions: items(e.sessions, 1000)
      .map((s) => ({ day: typeof s.day === 'string' && DAY.test(s.day) && iso(`${s.day}T12:00:00Z`) ? s.day : '', startPage: int(s.startPage, 0, 50_000), endPage: int(s.endPage, 0, 50_000) ?? -1, minutes: int(s.minutes, 1, 1440) }))
      .filter((s) => s.day && s.endPage >= 0 && (s.startPage === null || s.startPage <= s.endPage)),
    notes: items(e.notes, 200)
      .map((n) => ({
        kind: n.kind === 'quote' ? ('quote' as const) : ('note' as const),
        text: typeof n.text === 'string' ? n.text.trim().slice(0, MAX_NOTE_LENGTH) : '',
        page: int(n.page, 1, 100_000),
        createdAt: iso(n.createdAt) ?? new Date().toISOString(),
        updatedAt: iso(n.updatedAt) ?? new Date().toISOString(),
      }))
      .filter((n) => n.text),
  }
}

/** { books: RestoreBook[] }: one batch of a restore (see shared/restore.ts). */
export const handleRestore = withAuth(async ({ request, env, ctx, user }) => {
  const body = await readJsonObject(request, MAX_RESTORE_BYTES)
  if (!Array.isArray(body.books) || body.books.length === 0 || body.books.length > MAX_RESTORE_BATCH) {
    throw badRequest(`Send between 1 and ${MAX_RESTORE_BATCH} books at a time.`)
  }
  const counts = await restoreBooks(env, user, body.books.map(readEntry))
  await maybeEnrich(env, ctx)
  return json(counts)
})
