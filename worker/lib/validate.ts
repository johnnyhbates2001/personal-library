import { badRequest } from './http'

/**
 * Tiny validators for request bodies. Each returns the cleaned value or throws a
 * 400 with a message fit to show the user.
 *
 * Convention for optional text: `undefined` = field not sent (leave unchanged),
 * `null` = explicitly cleared. Blank strings become null.
 */

export function optionalString(value: unknown, field: string, maxLength: number): string | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  if (typeof value !== 'string') throw badRequest(`${field} must be text.`)
  const trimmed = value.trim()
  if (trimmed.length === 0) return null
  if (trimmed.length > maxLength) throw badRequest(`${field} is too long (max ${maxLength} characters).`)
  return trimmed
}

export function requiredString(value: unknown, field: string, maxLength: number): string {
  const result = optionalString(value, field, maxLength)
  if (!result) throw badRequest(`${field} is required.`)
  return result
}

export function optionalPositiveInt(value: unknown, field: string, max: number): number | null | undefined {
  if (value === undefined) return undefined
  if (value === null || value === '') return null
  const n = typeof value === 'string' ? Number(value.trim()) : value
  if (typeof n !== 'number' || !Number.isInteger(n) || n <= 0 || n > max) throw badRequest(`${field} must be a whole number between 1 and ${max}.`)
  return n
}

export function oneOf<T extends string>(value: unknown, field: string, allowed: readonly T[]): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw badRequest(`${field} must be one of: ${allowed.join(', ')}.`)
  }
  return value as T
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export function requiredId(value: unknown, field: string): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw badRequest(`${field} is not a valid id.`)
  return value
}

/** http(s) URLs only: anything else (javascript:, data:) would be unsafe in an <img>. */
export function optionalUrl(value: unknown, field: string): string | null | undefined {
  const text = optionalString(value, field, 2000)
  if (text === undefined || text === null) return text
  let url: URL
  try {
    url = new URL(text)
  } catch {
    throw badRequest(`${field} must be a web address.`)
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw badRequest(`${field} must be a web address.`)
  return url.toString()
}
