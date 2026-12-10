import { withAuth } from '../lib/auth'
import { badRequest, json, readJsonObject } from '../lib/http'
import { optionalString, requiredId, requiredString } from '../lib/validate'
import { lendCopy, listLoans, returnLoan } from '../services/loans'

export const handleLendCopy = withAuth(async ({ request, env, params, user }) => {
  const body = await readJsonObject(request)
  const borrower = requiredString(body.borrower, 'Borrower', 80)
  let lentAt = Date.now()
  if (body.lentAt !== undefined) {
    // Lent today or in the past; not before Folio could plausibly be tracking it.
    if (typeof body.lentAt !== 'number' || !Number.isFinite(body.lentAt) || body.lentAt > Date.now() + 86_400_000 || body.lentAt < Date.UTC(1990, 0, 1)) {
      throw badRequest('lentAt must be a date in the past.')
    }
    lentAt = Math.round(body.lentAt)
  }
  const note = optionalString(body.note, 'Note', 300) ?? null
  return json(await lendCopy(env, user, requiredId(params.copyId, 'copyId'), { borrower, lentAt, note }), { status: 201 })
})

export const handleReturnLoan = withAuth(async ({ env, params, user }) => json(await returnLoan(env, user, requiredId(params.loanId, 'loanId'))))

export const handleListLoans = withAuth(async ({ env, user }) => json(await listLoans(env, user)))
