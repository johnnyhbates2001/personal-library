import type { Env } from '../env'
import { HttpError } from './http'

/**
 * Fixed-window counter in D1. Coarse but free, and plenty for two people and the
 * occasional stray bot. Expired windows are swept lazily.
 */
export async function hitRateLimit(env: Env, key: string, limit: number, windowSeconds: number): Promise<boolean> {
  const now = Date.now()
  const windowMs = windowSeconds * 1000
  const windowStart = Math.floor(now / windowMs) * windowMs

  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)
     ON CONFLICT (key, window_start) DO UPDATE SET count = count + 1
     RETURNING count`,
  )
    .bind(key, windowStart)
    .first<{ count: number }>()

  // Roughly 1 request in 50 tidies up windows that ended over a day ago.
  if (Math.random() < 0.02) {
    await env.DB.prepare('DELETE FROM rate_limits WHERE window_start < ?').bind(now - 24 * 60 * 60 * 1000).run()
  }

  return (row?.count ?? 0) <= limit
}

export async function enforceRateLimit(env: Env, key: string, limit: number, windowSeconds: number, message: string): Promise<void> {
  if (!(await hitRateLimit(env, key, limit, windowSeconds))) {
    throw new HttpError(429, 'rate_limited', message)
  }
}

export function clientIp(request: Request): string {
  return request.headers.get('CF-Connecting-IP') ?? 'local'
}
