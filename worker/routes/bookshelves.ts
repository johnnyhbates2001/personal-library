import { withAuth } from '../lib/auth'
import { badRequest, json, readJsonObject } from '../lib/http'
import { requiredId } from '../lib/validate'
import {
  MAX_SHELVES,
  addShelf,
  appendEdition,
  convertPlace,
  createBookcase,
  createRoom,
  deleteBookcase,
  deleteRoom,
  deleteShelf,
  listShelves,
  renameRoom,
  setShelfBooks,
  shelveCopy,
  updateBookcase,
} from '../services/bookshelves'

const done = () => new Response(null, { status: 204 })

export const handleListShelves = withAuth(async ({ env, user }) => json(await listShelves(env, user)))

export const handleCreateRoom = withAuth(async ({ request, env, user }) => {
  const body = await readJsonObject(request)
  return json({ id: await createRoom(env, user, body.name) }, { status: 201 })
})

export const handleUpdateRoom = withAuth(async ({ request, env, params, user }) => {
  const body = await readJsonObject(request)
  await renameRoom(env, user, requiredId(params.roomId, 'roomId'), body.name)
  return done()
})

export const handleDeleteRoom = withAuth(async ({ env, params, user }) => {
  await deleteRoom(env, user, requiredId(params.roomId, 'roomId'))
  return done()
})

export const handleCreateBookcase = withAuth(async ({ request, env, user }) => {
  const body = await readJsonObject(request)
  const shelves = body.shelves ?? 5
  if (typeof shelves !== 'number' || !Number.isInteger(shelves) || shelves < 1 || shelves > MAX_SHELVES) {
    throw badRequest(`shelves must be a whole number from 1 to ${MAX_SHELVES}.`)
  }
  return json({ id: await createBookcase(env, user, requiredId(body.roomId, 'roomId'), body.name, shelves) }, { status: 201 })
})

export const handleUpdateBookcase = withAuth(async ({ request, env, params, user }) => {
  const body = await readJsonObject(request)
  await updateBookcase(env, user, requiredId(params.bookcaseId, 'bookcaseId'), {
    name: body.name,
    roomId: body.roomId === undefined ? undefined : requiredId(body.roomId, 'roomId'),
  })
  return done()
})

export const handleDeleteBookcase = withAuth(async ({ env, params, user }) => {
  await deleteBookcase(env, user, requiredId(params.bookcaseId, 'bookcaseId'))
  return done()
})

export const handleAddShelf = withAuth(async ({ env, params, user }) => json({ id: await addShelf(env, user, requiredId(params.bookcaseId, 'bookcaseId')) }, { status: 201 }))

export const handleDeleteShelf = withAuth(async ({ env, params, user }) => {
  await deleteShelf(env, user, requiredId(params.shelfId, 'shelfId'))
  return done()
})

/** The whole shelf, left to right: { copyIds }. */
export const handleSetShelfBooks = withAuth(async ({ request, env, params, user }) => {
  const body = await readJsonObject(request)
  if (!Array.isArray(body.copyIds)) throw badRequest('copyIds must be a list.')
  const copyIds = body.copyIds.map((id) => requiredId(id, 'copyIds'))
  await setShelfBooks(env, user, requiredId(params.shelfId, 'shelfId'), copyIds)
  return done()
})

/** Scanning left to right: { editionId } goes on the end. */
export const handleAppendToShelf = withAuth(async ({ request, env, params, user }) => {
  const body = await readJsonObject(request)
  return json(await appendEdition(env, user, requiredId(params.shelfId, 'shelfId'), requiredId(body.editionId, 'editionId')))
})

/** { shelfId } puts a copy at the end of that shelf; null takes it off its shelf. */
export const handleShelveCopy = withAuth(async ({ request, env, params, user }) => {
  const body = await readJsonObject(request)
  if (body.shelfId === undefined) throw badRequest('shelfId is required (null to take it off its shelf).')
  await shelveCopy(env, user, requiredId(params.copyId, 'copyId'), body.shelfId === null ? null : requiredId(body.shelfId, 'shelfId'))
  return done()
})

/** { place, shelfId? }: every copy filed under a typed place goes onto a shelf. */
export const handleConvertPlace = withAuth(async ({ request, env, user }) => {
  const body = await readJsonObject(request)
  if (typeof body.place !== 'string') throw badRequest('place must be text.')
  const shelfId = body.shelfId == null ? null : requiredId(body.shelfId, 'shelfId')
  return json(await convertPlace(env, user, body.place, shelfId))
})
