/**
 * Password hashing with PBKDF2-SHA256 via WebCrypto. Shared by the Worker and the
 * account scripts in scripts/ (Node has the same WebCrypto API), so both agree on
 * the format. Keep this file free of imports so Node can load it directly.
 *
 * 100,000 iterations is the most the Workers runtime allows for PBKDF2. The count is
 * stored per user so it can be raised later without breaking existing passwords.
 */
export const PBKDF2_ITERATIONS = 100_000

export interface PasswordHash {
  hash: string
  salt: string
  iterations: number
}

export function toHex(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  return Array.from(view, (b) => b.toString(16).padStart(2, '0')).join('')
}

function fromHex(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.substring(i * 2, i * 2 + 2), 16)
  return bytes
}

/** Constant-time comparison of equal-length hex strings. */
export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' }, key, 256)
  return toHex(bits)
}

export async function hashPassword(password: string): Promise<PasswordHash> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  return { hash: await derive(password, salt, PBKDF2_ITERATIONS), salt: toHex(salt), iterations: PBKDF2_ITERATIONS }
}

export async function verifyPassword(password: string, stored: PasswordHash): Promise<boolean> {
  const computed = await derive(password, fromHex(stored.salt), stored.iterations)
  return timingSafeEqualHex(computed, stored.hash)
}

export const MIN_PASSWORD_LENGTH = 10
export const MAX_PASSWORD_LENGTH = 200
