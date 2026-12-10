import { withAuth } from '../lib/auth'
import { badRequest, json, readJsonObject } from '../lib/http'
import { requiredId } from '../lib/validate'
import { addToUpNext, getUpNext, removeFromUpNext, reorderUpNext } from '../services/upNext'

export const handleGetUpNext = withAuth(async ({ env, user }) => json(await getUpNext(env, user)))

export const handleAddUpNext = withAuth(async ({ request, env, user }) => {
  const body = await readJsonObject(request)
  return json(await addToUpNext(env, user, requiredId(body.editionId, 'editionId')), { status: 201 })
})

export const handleRemoveUpNext = withAuth(async ({ env, params, user }) => {
  return json(await removeFromUpNext(env, user, requiredId(params.editionId, 'editionId')))
})

export const handleReorderUpNext = withAuth(async ({ request, env, user }) => {
  const body = await readJsonObject(request)
  if (!Array.isArray(body.editionIds) || body.editionIds.length > 500) throw badRequest('editionIds must be a list.')
  return json(await reorderUpNext(env, user, body.editionIds.map((id) => requiredId(id, 'editionId'))))
})
