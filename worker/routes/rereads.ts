import { MAX_RATING } from '../../shared/api'
import { withAuth } from '../lib/auth'
import { badRequest, json, readJsonObject } from '../lib/http'
import { requiredId } from '../lib/validate'
import { addPastRead, cancelReread, deletePastRead, startReread } from '../services/rereads'
import { readingDate } from './library'

/** "Read it again": keeps the finished read and starts a new one. */
export const handleStartReread = withAuth(async ({ env, params, user }) => json(await startReread(env, user, requiredId(params.editionId, 'editionId'))))

/** "Not re-reading after all": back to the last finished read. */
export const handleCancelReread = withAuth(async ({ env, params, user }) => json(await cancelReread(env, user, requiredId(params.editionId, 'editionId'))))

/** { startedAt?, finishedAt?, rating? }: an earlier read you remember. */
export const handleAddPastRead = withAuth(async ({ request, env, params, user }) => {
  const body = await readJsonObject(request)
  const rating = body.rating ?? null
  if (rating !== null && !(Number.isInteger(rating) && (rating as number) >= 1 && (rating as number) <= MAX_RATING)) {
    throw badRequest(`rating must be a whole number from 1 to ${MAX_RATING}.`)
  }
  return json(
    await addPastRead(env, user, requiredId(params.editionId, 'editionId'), {
      startedAt: readingDate(body.startedAt, 'startedAt') ?? null,
      finishedAt: readingDate(body.finishedAt, 'finishedAt') ?? null,
      rating: rating as number | null,
    }),
    { status: 201 },
  )
})

export const handleDeletePastRead = withAuth(async ({ env, params, user }) => json(await deletePastRead(env, user, requiredId(params.readId, 'readId'))))
