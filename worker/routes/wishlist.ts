import { withAuth } from '../lib/auth'
import { json, readJsonObject } from '../lib/http'
import { optionalString, requiredId } from '../lib/validate'
import { addToWishlist, getWishlist, moveWishlistItemToLibrary, removeFromWishlist } from '../services/wishlist'
import { parseOwnerChoice } from './library'

export const handleGetWishlist = withAuth(async ({ env, user }) => json(await getWishlist(env, user)))

export const handleAddWishlist = withAuth(async ({ request, env, user }) => {
  const body = await readJsonObject(request)
  return json(await addToWishlist(env, user, requiredId(body.editionId, 'editionId')), { status: 201 })
})

export const handleRemoveWishlist = withAuth(async ({ env, params, user }) => {
  return json(await removeFromWishlist(env, user, requiredId(params.itemId, 'itemId')))
})

export const handleMoveWishlistToLibrary = withAuth(async ({ request, env, params, user }) => {
  const body = await readJsonObject(request)
  const result = await moveWishlistItemToLibrary(
    env,
    user,
    requiredId(params.itemId, 'itemId'),
    parseOwnerChoice(body.owner ?? 'me'),
    body.allowAnotherCopy === true,
    optionalString(body.location, 'Location', 80) ?? null,
  )
  return json(result, { status: 201 })
})
