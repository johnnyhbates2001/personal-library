import { withAuth } from '../lib/auth'
import { badRequest, json, readJsonObject } from '../lib/http'
import { optionalString, requiredId, requiredString } from '../lib/validate'
import { borrowBook, deleteBorrowing, listLenders, returnBorrowing, updateBorrowing } from '../services/borrowings'
import { dismissSuggestion, listReceived, suggestBook } from '../services/suggestions'

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** A due date: a real YYYY-MM-DD day (any day: an overdue book can still be entered), or null. */
function dueOn(value: unknown): string | null | undefined {
  if (value === undefined || value === null || value === '') return value === '' ? null : value
  if (typeof value !== 'string' || !DAY.test(value) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) {
    throw badRequest('dueOn must be a date like 2026-12-24.')
  }
  if (value < '2000-01-01' || value > '2100-01-01') throw badRequest('That due date looks wrong.')
  return value
}

const lender = (value: unknown) => requiredString(value, 'Who it’s from', 80)

/** { lender, dueOn?, note? } */
export const handleBorrowBook = withAuth(async ({ request, env, params, user }) => {
  const body = await readJsonObject(request)
  return json(
    await borrowBook(env, user, requiredId(params.editionId, 'editionId'), {
      lender: lender(body.lender),
      dueOn: dueOn(body.dueOn) ?? null,
      note: optionalString(body.note, 'Note', 300) ?? null,
    }),
    { status: 201 },
  )
})

/** { lender?, dueOn?, note? }: only your own. */
export const handleUpdateBorrowing = withAuth(async ({ request, env, params, user }) => {
  const body = await readJsonObject(request)
  return json(
    await updateBorrowing(env, user, requiredId(params.borrowingId, 'borrowingId'), {
      lender: body.lender === undefined ? undefined : lender(body.lender),
      dueOn: dueOn(body.dueOn),
      note: optionalString(body.note, 'Note', 300),
    }),
  )
})

export const handleReturnBorrowing = withAuth(async ({ env, params, user }) => json(await returnBorrowing(env, user, requiredId(params.borrowingId, 'borrowingId'))))
export const handleDeleteBorrowing = withAuth(async ({ env, params, user }) => json(await deleteBorrowing(env, user, requiredId(params.borrowingId, 'borrowingId'))))
export const handleListLenders = withAuth(async ({ env, user }) => json({ lenders: await listLenders(env, user) }))

// ─── "You'd like this" ───────────────────────────────────────────────────────────

/** { toUserId, message? } */
export const handleSuggestBook = withAuth(async ({ request, env, params, user }) => {
  const body = await readJsonObject(request)
  return json(
    await suggestBook(env, user, requiredId(params.editionId, 'editionId'), {
      toUserId: requiredId(body.toUserId, 'toUserId'),
      message: optionalString(body.message, 'Message', 280) ?? null,
    }),
    { status: 201 },
  )
})

export const handleListSuggestions = withAuth(async ({ env, user }) => json(await listReceived(env, user)))

export const handleDismissSuggestion = withAuth(async ({ env, params, user }) => {
  await dismissSuggestion(env, user, requiredId(params.suggestionId, 'suggestionId'))
  return new Response(null, { status: 204 })
})
