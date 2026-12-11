import { EDITABLE_FIELDS, HOUSEHOLD_STATUS_FILTERS, MAX_BULK_BOOKS, MAX_RATING, MAX_TAG_LENGTH, type BulkAction, READING_STATUSES, SPECIAL_TAGS, type SpecialTag, type EditableEditionFields, type LibraryPage, type LibrarySort, type OwnerChoice, type PickLength, type StatusFilter } from '../../shared/api'
import { withAuth } from '../lib/auth'
import { badRequest, json, readJsonObject } from '../lib/http'
import { oneOf, optionalPositiveInt, optionalString, optionalUrl, requiredId, requiredString } from '../lib/validate'
import { queryLibrary, type LibraryQuery } from '../db/library'
import { bulkEdit } from '../services/bulk'
import { addToLibrary, changeCopyOwner, getBookDetail, removeCopy, setProgress, setRating, setReadingDates, setReadingStatus, updateBookDetails } from '../services/library'
import { getSeriesForBook, maybeEnrich } from '../services/series'
import { getRelatedBooks } from '../services/related'
import { listLocations, pickNextRead, setCopyLocation, setCopySpecial } from '../services/shelf'
import { getTidyList } from '../services/tidy'
import { deleteSession, logSession, parseDay, parseToday } from '../services/sessions'

const PAGE_SIZE_MAX = 120

export function parseOwnerChoice(value: unknown): OwnerChoice {
  if (value === 'me' || value === 'ours') return value
  if (typeof value === 'string' && value.startsWith('member:')) {
    requiredId(value.slice(7), 'owner')
    return value as OwnerChoice
  }
  throw badRequest('owner must be "me", "ours" or "member:<id>".')
}

export const handleListLibrary = withAuth(async ({ env, ctx, url, user }) => {
  const p = url.searchParams
  const ownerParam = p.get('owner') ?? 'all'
  let owner: LibraryQuery['owner']
  if (ownerParam === 'all') owner = { kind: 'all' }
  else if (ownerParam === 'ours') owner = { kind: 'ours' }
  else if (ownerParam === 'lent') owner = { kind: 'lent' }
  else if (ownerParam === 'mine') owner = { kind: 'user', userId: user.id }
  else if (ownerParam.startsWith('member:')) owner = { kind: 'user', userId: requiredId(ownerParam.slice(7), 'owner') }
  else throw badRequest('Unknown owner filter.')

  const offset = Math.max(0, Number.parseInt(p.get('offset') ?? '0', 10) || 0)
  const limit = Math.min(PAGE_SIZE_MAX, Math.max(1, Number.parseInt(p.get('limit') ?? '60', 10) || 60))
  const { books, total } = await queryLibrary(env.DB, user, {
    search: (p.get('q') ?? '').trim().slice(0, 200),
    owner,
    status: oneOf<StatusFilter>(p.get('status') ?? 'all', 'status', ['all', ...READING_STATUSES, ...HOUSEHOLD_STATUS_FILTERS]),
    sort: oneOf<LibrarySort>(p.get('sort') ?? 'author', 'sort', ['added', 'title', 'author', 'series', 'rating', 'year']),
    location: p.get('location')?.trim().slice(0, 80) || null,
    special: p.get('special') === '1',
    tag: p.get('tag')?.replace(/\s+/g, ' ').trim().slice(0, 40) || null,
    offset,
    limit,
  })
  // New books on the shelf: find their series (and page counts) in the background.
  if (offset === 0) await maybeEnrich(env, ctx)
  const page: LibraryPage = { books, total, nextOffset: offset + books.length < total ? offset + books.length : null }
  return json(page)
})

export const handleAddToLibrary = withAuth(async ({ request, env, user }) => {
  const body = await readJsonObject(request)
  const result = await addToLibrary(env, user, requiredId(body.editionId, 'editionId'), parseOwnerChoice(body.owner ?? 'me'), body.allowAnotherCopy === true, optionalString(body.location, 'Location', 80) ?? null)
  return json(result, { status: 201 })
})

export const handleGetBook = withAuth(async ({ env, params, user }) => {
  return json(await getBookDetail(env, user, requiredId(params.editionId, 'editionId')))
})

export const handleSetProgress = withAuth(async ({ request, env, params, user }) => {
  const body = await readJsonObject(request)
  const { page } = body
  if (page !== null && !(Number.isInteger(page) && (page as number) >= 0 && (page as number) <= 50_000)) {
    throw badRequest('page must be a whole number of pages, or null to clear it.')
  }
  return json(await setProgress(env, user, requiredId(params.editionId, 'editionId'), page as number | null, parseToday(body.today)))
})

export const handleGetRelated = withAuth(async ({ env, params, user }) => json(await getRelatedBooks(env, user, requiredId(params.editionId, 'editionId'))))

export const handleGetSeries = withAuth(async ({ env, params, user }) => json(await getSeriesForBook(env, user, requiredId(params.editionId, 'editionId'))))

export const handleSetStatus = withAuth(async ({ request, env, params, user }) => {
  const body = await readJsonObject(request)
  const status = oneOf(body.status, 'status', READING_STATUSES)
  return json(await setReadingStatus(env, user, requiredId(params.editionId, 'editionId'), status, parseToday(body.today)))
})

export const handleSetRating = withAuth(async ({ request, env, params, user }) => {
  const body = await readJsonObject(request)
  const { rating } = body
  if (rating !== null && !(Number.isInteger(rating) && (rating as number) >= 1 && (rating as number) <= MAX_RATING)) {
    throw badRequest(`rating must be a whole number from 1 to ${MAX_RATING}, or null to clear it.`)
  }
  return json(await setRating(env, user, requiredId(params.editionId, 'editionId'), rating as number | null))
})

/** Validates a partial set of book details. Only fields present are changed. */
export function parseEditableFields(body: Record<string, unknown>): Partial<EditableEditionFields> {
  const changes: Partial<EditableEditionFields> = {}
  const text = (field: keyof EditableEditionFields, max: number) => {
    const value = optionalString(body[field], field, max)
    if (value !== undefined) (changes as Record<string, unknown>)[field] = value
  }
  if (body.title !== undefined) changes.title = requiredString(body.title, 'Title', 500)
  text('subtitle', 500)
  text('authors', 500)
  text('publisher', 300)
  text('publishedDate', 40)
  text('description', 6000)
  text('language', 20)
  text('editionName', 200)
  text('series', 200)
  text('seriesNumber', 20)
  const pageCount = optionalPositiveInt(body.pageCount, 'Page count', 49_999)
  if (pageCount !== undefined) changes.pageCount = pageCount
  const coverUrl = optionalUrl(body.coverUrl, 'Cover image')
  if (coverUrl !== undefined) changes.coverUrl = coverUrl
  for (const key of Object.keys(body)) {
    if (!(EDITABLE_FIELDS as readonly string[]).includes(key) && key !== 'isbn') throw badRequest(`Unknown field: ${key}`)
  }
  return changes
}

export const handleUpdateBook = withAuth(async ({ request, env, params, user }) => {
  const changes = parseEditableFields(await readJsonObject(request))
  return json(await updateBookDetails(env, user, requiredId(params.editionId, 'editionId'), changes))
})

export const handleRemoveCopy = withAuth(async ({ env, params, user }) => {
  await removeCopy(env, user, requiredId(params.copyId, 'copyId'))
  return json({ ok: true })
})

export const handleChangeCopyOwner = withAuth(async ({ request, env, params, user }) => {
  const body = await readJsonObject(request)
  return json(await changeCopyOwner(env, user, requiredId(params.copyId, 'copyId'), parseOwnerChoice(body.owner)))
})

// ─── Where's that book, and picking the next read ─────────────────────────────────

export const handleSetCopyLocation = withAuth(async ({ request, env, params, user }) => {
  const body = await readJsonObject(request)
  if (body.location === undefined) throw badRequest('location is required (null to clear it).')
  return json(await setCopyLocation(env, user, requiredId(params.copyId, 'copyId'), optionalString(body.location, 'Location', 80) ?? null))
})

export const handleListLocations = withAuth(async ({ env, user }) => json(await listLocations(env, user)))

export const handlePickNextRead = withAuth(async ({ env, url, user }) => {
  const p = url.searchParams
  const exclude = (p.get('exclude') ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
    .slice(0, 100)
    .map((id) => requiredId(id, 'exclude'))
  return json(
    await pickNextRead(env, user, {
      who: oneOf<'me' | 'both'>(p.get('who') ?? 'me', 'who', ['me', 'both']),
      length: oneOf<PickLength>(p.get('length') ?? 'any', 'length', ['any', 'short', 'medium', 'long']),
      location: p.get('location')?.trim().slice(0, 80) || null,
      exclude,
    }),
  )
})

export const handleSetCopySpecial = withAuth(async ({ request, env, params, user }) => {
  const body = await readJsonObject(request)
  const tags = body.tags ?? []
  if (!Array.isArray(tags) || tags.length > SPECIAL_TAGS.length || !tags.every((t) => (SPECIAL_TAGS as readonly unknown[]).includes(t))) {
    throw badRequest(`tags must be a list of: ${SPECIAL_TAGS.join(', ')}.`)
  }
  const note = optionalString(body.note, 'Note', 300) ?? null
  return json(await setCopySpecial(env, user, requiredId(params.copyId, 'copyId'), tags as SpecialTag[], note))
})

/** A date for a reading state: a timestamp no earlier than 1900 and no later than
 *  tomorrow (time zones), or null to clear it. */
export function readingDate(value: unknown, field: string): number | null | undefined {
  if (value === undefined || value === null) return value
  if (typeof value !== 'number' || !Number.isFinite(value) || value < Date.UTC(1900, 0, 1) || value > Date.now() + 86_400_000) {
    throw badRequest(`${field} must be a date between 1900 and today.`)
  }
  return Math.round(value)
}

export const handleSetReadingDates = withAuth(async ({ request, env, params, user }) => {
  const body = await readJsonObject(request)
  return json(
    await setReadingDates(env, user, requiredId(params.editionId, 'editionId'), {
      startedAt: readingDate(body.startedAt, 'startedAt'),
      finishedAt: readingDate(body.finishedAt, 'finishedAt'),
    }),
  )
})

// ─── Reading sessions ────────────────────────────────────────────────────────────

function sessionPage(value: unknown, field: string): number {
  if (!(Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 50_000)) throw badRequest(`${field} must be a whole number of pages.`)
  return value as number
}

export const handleLogSession = withAuth(async ({ request, env, params, user }) => {
  const body = await readJsonObject(request)
  const editionId = requiredId(params.editionId, 'editionId')
  const minutes = body.minutes ?? null
  if (minutes !== null && !(Number.isInteger(minutes) && (minutes as number) >= 1 && (minutes as number) <= 1440)) {
    throw badRequest('minutes must be a whole number from 1 to 1440, or null.')
  }
  await logSession(env, user, editionId, {
    day: parseDay(body.day, 'day'),
    startPage: body.startPage === undefined ? undefined : body.startPage === null ? null : sessionPage(body.startPage, 'startPage'),
    endPage: sessionPage(body.endPage, 'endPage'),
    minutes: minutes as number | null,
    replaces: body.replaces === undefined || body.replaces === null ? undefined : requiredId(body.replaces, 'replaces'),
  })
  return json(await getBookDetail(env, user, editionId, { force: true }))
})

export const handleDeleteSession = withAuth(async ({ env, params, user }) => {
  const editionId = await deleteSession(env, user, requiredId(params.sessionId, 'sessionId'))
  return json(await getBookDetail(env, user, editionId, { force: true }))
})

export const handleGetTidyList = withAuth(async ({ env, user }) => json(await getTidyList(env, user)))

/** { editionIds, action }: one change to many books (see services/bulk.ts). */
export const handleBulkEdit = withAuth(async ({ request, env, user }) => {
  const body = await readJsonObject(request)
  if (!Array.isArray(body.editionIds) || body.editionIds.length === 0 || body.editionIds.length > MAX_BULK_BOOKS) {
    throw badRequest(`editionIds must list 1 to ${MAX_BULK_BOOKS} books.`)
  }
  const editionIds = [...new Set(body.editionIds.map((id) => requiredId(id, 'editionIds')))]
  const raw = body.action
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw badRequest('action is required.')
  const a = raw as Record<string, unknown>
  const kind = oneOf<BulkAction['kind']>(a.kind, 'action.kind', ['place', 'shelf', 'addTag', 'removeTag', 'owner', 'markRead', 'upNext', 'remove'])
  const action: BulkAction =
    kind === 'place'
      ? { kind, location: optionalString(a.location, 'Location', 80) ?? null }
      : kind === 'shelf'
        ? { kind, shelfId: requiredId(a.shelfId, 'shelfId') }
        : kind === 'addTag' || kind === 'removeTag'
          ? { kind, tag: requiredString(a.tag, 'Tag', MAX_TAG_LENGTH) }
          : kind === 'owner'
            ? { kind, owner: parseOwnerChoice(a.owner) }
            : { kind }
  return json(await bulkEdit(env, user, editionIds, action))
})
