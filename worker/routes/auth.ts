import type { MeResponse } from '../../shared/api'
import type { RouteContext } from '../lib/router'
import { HttpError, json, readJsonObject } from '../lib/http'
import { createSession, deleteSession, renewSessionIfStale, withAuth } from '../lib/auth'
import { clearedSessionCookie, readSessionCookie, sessionCookie } from '../lib/cookies'
import { clientIp, enforceRateLimit } from '../lib/rateLimit'
import { MAX_PASSWORD_LENGTH, verifyPassword } from '../lib/password'
import { findUserByUsername, getHousehold, listHouseholdMembers } from '../db/users'
import { optionalString } from '../lib/validate'

// A well-formed stand-in that matches no password. Checking it for an unknown
// username costs the same PBKDF2 work as a wrong password, so response timing
// doesn't reveal which usernames exist.
const DUMMY_HASH = {
  hash: '9b4c8a1f0e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a3928170615e4d3',
  salt: '00112233445566778899aabbccddeeff',
  iterations: 100_000,
}

export async function handleLogin({ request, env, url }: RouteContext): Promise<Response> {
  const body = await readJsonObject(request)
  const username = optionalString(body.username, 'username', 64)?.trim()
  const password = typeof body.password === 'string' ? body.password : ''
  if (!username || !password || password.length > MAX_PASSWORD_LENGTH) {
    throw new HttpError(400, 'invalid_request', 'Enter your username and password.')
  }

  const tooMany = 'Too many sign-in attempts. Please wait a few minutes and try again.'
  await enforceRateLimit(env, `login:ip:${clientIp(request)}`, 20, 15 * 60, tooMany)
  await enforceRateLimit(env, `login:user:${username.toLowerCase()}`, 10, 15 * 60, tooMany)

  const user = await findUserByUsername(env.DB, username)
  const ok = await verifyPassword(
    password,
    user ? { hash: user.password_hash, salt: user.password_salt, iterations: user.password_iterations } : DUMMY_HASH,
  )
  if (!user || !ok) throw new HttpError(401, 'unauthorized', 'That username and password don’t match.')

  const token = await createSession(env, user.id)
  return json(await buildMe(env.DB, user.id, user.household_id, env.APP_VERSION), {
    headers: { 'Set-Cookie': sessionCookie(url, token) },
  })
}

export async function handleLogout({ request, env, url }: RouteContext): Promise<Response> {
  const token = readSessionCookie(request)
  if (token) await deleteSession(env, token)
  return json({ ok: true }, { headers: { 'Set-Cookie': clearedSessionCookie(url) } })
}

export const handleMe = withAuth(async ({ request, env, url, user }) => {
  const me = await buildMe(env.DB, user.id, user.householdId, env.APP_VERSION)
  // Every app launch calls this, so a phone in regular use is never signed out.
  const token = readSessionCookie(request)
  const renewed = token ? await renewSessionIfStale(env, token) : false
  return json(me, renewed && token ? { headers: { 'Set-Cookie': sessionCookie(url, token) } } : undefined)
})

async function buildMe(db: D1Database, userId: string, householdId: string, appVersion: string): Promise<MeResponse> {
  const [household, members] = await Promise.all([getHousehold(db, householdId), listHouseholdMembers(db, householdId)])
  const me = members.find((m) => m.id === userId)
  if (!household || !me) throw new HttpError(401, 'unauthorized', 'Please sign in again.')
  return { user: me, household: { id: household.id, name: household.name, members }, appVersion }
}
