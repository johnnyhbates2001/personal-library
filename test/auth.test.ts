import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { api, createWorld, PASSWORD } from './helpers'
import { sha256Hex } from '../worker/lib/ids'

async function login(username: string, password: string, headers: Record<string, string> = {}) {
  return api(null, 'POST', '/api/auth/login', { username, password }, headers)
}

describe('sign in', () => {
  it('signs in with the right password and sets a secure, HttpOnly cookie', async () => {
    await createWorld()
    const res = await login('alex', PASSWORD)
    expect(res.status).toBe(200)
    expect(res.body.user.username).toBe('alex')
    expect(res.body.household.members.map((m: { username: string }) => m.username).sort()).toEqual(['alex', 'sam'])
    const cookie = res.headers.get('Set-Cookie')!
    expect(cookie).toMatch(/^folio_session=[0-9a-f]{64};/)
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('Secure')
    expect(cookie).toContain('SameSite=Lax')
  })

  it('treats usernames case-insensitively', async () => {
    await createWorld()
    expect((await login('ALEX', PASSWORD)).status).toBe(200)
  })

  it('gives the same answer for a wrong password and an unknown user', async () => {
    await createWorld()
    const wrong = await login('alex', 'not the password')
    const unknown = await login('nobody', PASSWORD)
    expect(wrong.status).toBe(401)
    expect(unknown.status).toBe(401)
    expect(wrong.body.error.message).toBe(unknown.body.error.message)
  })

  it('never returns password material', async () => {
    await createWorld()
    const res = await login('alex', PASSWORD)
    expect(JSON.stringify(res.body)).not.toMatch(/password|salt|hash/i)
  })

  it('rate-limits repeated failures for one username', async () => {
    await createWorld()
    for (let i = 0; i < 10; i++) expect((await login('alex', `wrong-${i}`)).status).toBe(401)
    const limited = await login('alex', PASSWORD)
    expect(limited.status).toBe(429)
    expect(limited.body.error.code).toBe('rate_limited')
  })
})

describe('sessions', () => {
  it('requires a session for personal data', async () => {
    await createWorld()
    for (const path of ['/api/me', '/api/library', '/api/up-next', '/api/wishlist', '/api/export']) {
      const res = await api(null, 'GET', path)
      expect(res.status, path).toBe(401)
    }
  })

  it('rejects a forged or malformed cookie', async () => {
    await createWorld()
    const forged = { id: 'x', username: 'x', householdId: 'x', cookie: `folio_session=${'a'.repeat(64)}` }
    expect((await api(forged, 'GET', '/api/me')).status).toBe(401)
    const malformed = { ...forged, cookie: "folio_session=' OR 1=1 --" }
    expect((await api(malformed, 'GET', '/api/me')).status).toBe(401)
  })

  it('stores only a hash of the session token', async () => {
    const { alex } = await createWorld()
    const token = alex.cookie.split('=')[1]
    const raw = await env.DB.prepare('SELECT COUNT(*) AS n FROM sessions WHERE id = ?').bind(token).first<{ n: number }>()
    const hashed = await env.DB.prepare('SELECT COUNT(*) AS n FROM sessions WHERE id = ?').bind(await sha256Hex(token)).first<{ n: number }>()
    expect(raw!.n).toBe(0)
    expect(hashed!.n).toBe(1)
  })

  it('rejects an expired session', async () => {
    const { alex } = await createWorld()
    await env.DB.prepare('UPDATE sessions SET expires_at = ?').bind(Date.now() - 1000).run()
    expect((await api(alex, 'GET', '/api/me')).status).toBe(401)
  })

  it('signs out by deleting the session', async () => {
    const { alex } = await createWorld()
    expect((await api(alex, 'GET', '/api/me')).status).toBe(200)
    const out = await api(alex, 'POST', '/api/auth/logout')
    expect(out.headers.get('Set-Cookie')).toContain('Max-Age=0')
    expect((await api(alex, 'GET', '/api/me')).status).toBe(401)
  })

  it('renews a session that is in regular use', async () => {
    const { alex } = await createWorld()
    const twoDaysAgo = Date.now() - 2 * 24 * 60 * 60 * 1000
    await env.DB.prepare('UPDATE sessions SET renewed_at = ?, expires_at = ?').bind(twoDaysAgo, Date.now() + 1000).run()
    const res = await api(alex, 'GET', '/api/me')
    expect(res.headers.get('Set-Cookie')).toContain('Max-Age=')
    const row = await env.DB.prepare('SELECT expires_at FROM sessions WHERE user_id = ?').bind(alex.id).first<{ expires_at: number }>()
    expect(row!.expires_at).toBeGreaterThan(Date.now() + 29 * 24 * 60 * 60 * 1000)
  })
})

describe('CSRF', () => {
  it('blocks writes from another origin', async () => {
    const { alex } = await createWorld()
    const res = await api(alex, 'POST', '/api/auth/logout', undefined, { Origin: 'https://evil.example' })
    expect(res.status).toBe(403)
    // ...and the session survived.
    expect((await api(alex, 'GET', '/api/me')).status).toBe(200)
  })

  it('blocks cross-site writes identified only by Sec-Fetch-Site', async () => {
    const { alex } = await createWorld()
    const res = await api(alex, 'POST', '/api/library', { editionId: crypto.randomUUID(), owner: 'me' }, { Origin: '', 'Sec-Fetch-Site': 'cross-site' })
    expect(res.status).toBe(403)
  })

  it('requires JSON bodies', async () => {
    const { alex } = await createWorld()
    const res = await api(alex, 'POST', '/api/library', undefined, { 'Content-Type': 'text/plain' })
    expect(res.status).toBe(415)
  })
})
