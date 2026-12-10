import { MAX_TAG_LENGTH, MAX_TAGS_PER_BOOK } from '../../shared/api'
import { withAuth } from '../lib/auth'
import { badRequest, json, readJsonObject } from '../lib/http'
import { requiredId, requiredString } from '../lib/validate'
import { deleteTag, getTag, listTags, renameTag, setBookTags } from '../services/tags'

export const handleListTags = withAuth(async ({ env, user }) => json(await listTags(env, user)))

export const handleGetTag = withAuth(async ({ env, params, user }) => json(await getTag(env, user, params.name ?? '')))

export const handleSetBookTags = withAuth(async ({ request, env, params, user }) => {
  const body = await readJsonObject(request)
  const { tags } = body
  // Generous here: duplicates and blanks are tidied away before the limit is checked.
  if (!Array.isArray(tags) || tags.length > MAX_TAGS_PER_BOOK * 2 || !tags.every((t) => typeof t === 'string' && t.length <= MAX_TAG_LENGTH * 2)) {
    throw badRequest(`tags must be a list of names, each at most ${MAX_TAG_LENGTH} characters.`)
  }
  return json(await setBookTags(env, user, requiredId(params.editionId, 'editionId'), tags as string[]))
})

export const handleRenameTag = withAuth(async ({ request, env, params, user }) => {
  const body = await readJsonObject(request)
  return json(await renameTag(env, user, params.name ?? '', requiredString(body.name, 'Name', MAX_TAG_LENGTH)))
})

export const handleDeleteTag = withAuth(async ({ env, params, user }) => {
  await deleteTag(env, user, params.name ?? '')
  return new Response(null, { status: 204 })
})
