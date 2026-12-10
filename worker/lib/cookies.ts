const SESSION_COOKIE = 'folio_session'
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30 // 30 days, renewed while in use

export function readSessionCookie(request: Request): string | null {
  const header = request.headers.get('Cookie')
  if (!header) return null
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq === -1) continue
    if (part.slice(0, eq).trim() !== SESSION_COOKIE) continue
    const value = part.slice(eq + 1).trim()
    // Tokens are 64 hex chars; ignore anything else outright.
    return /^[0-9a-f]{64}$/.test(value) ? value : null
  }
  return null
}

/** `Secure` whenever the request arrived over https: always in production, and not
 *  under plain-http local development, where the browser would drop the cookie. */
export function sessionCookie(url: URL, token: string): string {
  const secure = url.protocol === 'https:' ? '; Secure' : ''
  return `${SESSION_COOKIE}=${token}; HttpOnly${secure}; SameSite=Lax; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}`
}

export function clearedSessionCookie(url: URL): string {
  const secure = url.protocol === 'https:' ? '; Secure' : ''
  return `${SESSION_COOKIE}=; HttpOnly${secure}; SameSite=Lax; Path=/; Max-Age=0`
}
