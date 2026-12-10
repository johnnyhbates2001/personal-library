import { toHex } from './password'

export function newId(): string {
  return crypto.randomUUID()
}

/** 256-bit random session token, sent to the browser in the cookie. */
export function newSessionToken(): string {
  return toHex(crypto.getRandomValues(new Uint8Array(32)))
}

export async function sha256Hex(value: string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))
}
