import type { Env } from '../env'
import type { Handler, RouteContext } from './router'
import { HttpError } from './http'
import { newSessionToken, sha256Hex } from './ids'
import { readSessionCookie, SESSION_MAX_AGE_SECONDS } from './cookies'
import { findUserBySessionId, type SessionUser } from '../db/users'

/** How often an active session's expiry is pushed forward: at most once a day, so a
 *  phone that opens Folio regularly stays signed in without a write per request. */
const RENEW_AFTER_MS = 24 * 60 * 60 * 1000

export async function createSession(env: Env, userId: string): Promise<string> {
  const token = newSessionToken()
  const now = Date.now()
  await env.DB.prepare('INSERT INTO sessions (id, user_id, created_at, expires_at, renewed_at) VALUES (?, ?, ?, ?, ?)')
    .bind(await sha256Hex(token), userId, now, now + SESSION_MAX_AGE_SECONDS * 1000, now)
    .run()
  // Opportunistic sweep of long-expired sessions; there's no cron to do it.
  await env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now).run()
  return token
}

export async function deleteSession(env: Env, token: string): Promise<void> {
  await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(await sha256Hex(token)).run()
}

/** Slides the session's expiry forward if it was last renewed over a day ago.
 *  Returns true when it did, so the caller can refresh the cookie's Max-Age too. */
export async function renewSessionIfStale(env: Env, token: string): Promise<boolean> {
  const now = Date.now()
  const result = await env.DB.prepare('UPDATE sessions SET expires_at = ?, renewed_at = ? WHERE id = ? AND expires_at > ? AND renewed_at < ?')
    .bind(now + SESSION_MAX_AGE_SECONDS * 1000, now, await sha256Hex(token), now, now - RENEW_AFTER_MS)
    .run()
  return result.meta.changes > 0
}

export async function getSessionUser(request: Request, env: Env): Promise<SessionUser | null> {
  const token = readSessionCookie(request)
  if (!token) return null
  return findUserBySessionId(env.DB, await sha256Hex(token), Date.now())
}

export type AuthedContext = RouteContext & { user: SessionUser }
type AuthedHandler = (context: AuthedContext) => Promise<Response> | Response

/** Wraps a handler so it only runs for a signed-in caller. Every user-specific route
 *  takes the user from here — never from anything the client sends. */
export function withAuth(handler: AuthedHandler): Handler {
  return async (context) => {
    const user = await getSessionUser(context.request, context.env)
    if (!user) throw new HttpError(401, 'unauthorized', 'Please sign in again.')
    return handler({ ...context, user })
  }
}
