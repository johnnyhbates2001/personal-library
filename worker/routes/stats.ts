import { withAuth } from '../lib/auth'
import { badRequest, json, readJsonObject } from '../lib/http'
import { getStats, setGoal } from '../services/stats'

function parseYear(value: unknown): number {
  const year = typeof value === 'string' ? Number(value) : value
  if (typeof year !== 'number' || !Number.isInteger(year) || year < 1900 || year > 3000) throw badRequest('year must be a year like 2026.')
  return year
}

export const handleGetStats = withAuth(async ({ env, url, user }) => {
  // The phone's offset from UTC in minutes (as Date#getTimezoneOffset gives it), so
  // a book finished late on 31 December counts in the right year.
  const tz = Number(url.searchParams.get('tz') ?? '0')
  if (!Number.isInteger(tz) || Math.abs(tz) > 14 * 60) throw badRequest('tz must be a time-zone offset in minutes.')
  const year = url.searchParams.has('year') ? parseYear(url.searchParams.get('year')) : new Date(Date.now() - tz * 60_000).getUTCFullYear()
  return json(await getStats(env, user, year, tz))
})

export const handleSetGoal = withAuth(async ({ request, env, user }) => {
  const body = await readJsonObject(request)
  const year = parseYear(body.year)
  if (body.target !== null && typeof body.target !== 'number') throw badRequest('target must be a number, or null to clear it.')
  await setGoal(env, user, year, body.target as number | null)
  return new Response(null, { status: 204 })
})
