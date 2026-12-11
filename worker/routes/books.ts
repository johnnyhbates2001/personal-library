import type { ManualBookRequest } from '../../shared/api'
import { withAuth } from '../lib/auth'
import { badRequest, json, readJsonObject } from '../lib/http'
import { oneOf, optionalString, requiredId } from '../lib/validate'
import { getAuthor } from '../services/authors'
import { isOlEditionId, isOlWorkId, type SearchField } from '../providers/openLibrary'
import { linkToOpenLibrary, createManualEdition, getWorkDetail, importOpenLibraryEdition, importTypicalEdition, listWorkEditions, lookupIsbn, searchWorks } from '../services/catalog'
import { parseEditableFields } from './library'

export const handleLookupIsbn = withAuth(async ({ env, params, user }) => json(await lookupIsbn(env, user, params.isbn)))

export const handleSearch = withAuth(async ({ env, url, user }) => {
  const q = (url.searchParams.get('q') ?? '').slice(0, 200)
  const field = oneOf<SearchField>(url.searchParams.get('by') ?? 'any', 'by', ['any', 'title', 'author'])
  return json({ results: await searchWorks(env, user, q, field) })
})

export const handleWorkEditions = withAuth(async ({ env, params, user }) => {
  if (!isOlWorkId(params.workId)) throw badRequest('Unknown work.')
  return json({ editions: await listWorkEditions(env, user, params.workId) })
})

export const handleImportOpenLibraryEdition = withAuth(async ({ env, params, user }) => {
  if (!isOlEditionId(params.editionId)) throw badRequest('Unknown edition.')
  return json(await importOpenLibraryEdition(env, user, params.editionId))
})

export const handleManualBook = withAuth(async ({ request, env, user }) => {
  const body = await readJsonObject(request)
  const fields = parseEditableFields(body)
  if (!fields.title) throw badRequest('A title is required.')
  const input: ManualBookRequest = { ...fields, title: fields.title, isbn: optionalString(body.isbn, 'ISBN', 20) ?? null }
  return json(await createManualEdition(env, user, input), { status: 201 })
})

export const handleGetWork = withAuth(async ({ env, params, user }) => {
  if (!isOlWorkId(params.workId)) throw badRequest('Unknown work.')
  return json(await getWorkDetail(env, user, params.workId))
})

/** A typical edition of a book, brought into Folio, for adding without choosing one. */
export const handleImportTypicalEdition = withAuth(async ({ env, params, user }) => {
  if (!isOlWorkId(params.workId)) throw badRequest('Unknown work.')
  return json(await importTypicalEdition(env, user, params.workId))
})

/** An author's page: the household's books by them and their other works. */
export const handleGetAuthor = withAuth(async ({ env, params, user }) => json(await getAuthor(env, user, requiredId(params.authorId, 'authorId'))))

/** { openLibraryWorkId }: links a hand-entered book to its Open Library work. */
export const handleLinkBook = withAuth(async ({ request, env, params, user }) => {
  const body = await readJsonObject(request)
  const workId = typeof body.openLibraryWorkId === 'string' ? body.openLibraryWorkId : ''
  if (!isOlWorkId(workId)) throw badRequest('Choose a book from the search.')
  return json(await linkToOpenLibrary(env, user, requiredId(params.editionId, 'editionId'), workId))
})
