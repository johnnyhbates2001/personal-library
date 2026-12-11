import type { ApiErrorBody, ApiErrorCode } from '../../shared/api'

/**
 * Thrown anywhere in a request to end it with a clean JSON error. The message is
 * shown to the person using the app, so keep it friendly and free of internals.
 */
export class HttpError extends Error {
  readonly status: number
  readonly code: ApiErrorCode
  readonly details?: Record<string, unknown>

  constructor(status: number, code: ApiErrorCode, message: string, details?: Record<string, unknown>) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

const NO_STORE = { 'Cache-Control': 'no-store' }

export function json(data: unknown, init?: ResponseInit): Response {
  const headers = new Headers(init?.headers)
  // Personal data: never let a browser, proxy or service worker keep a copy.
  if (!headers.has('Cache-Control')) headers.set('Cache-Control', NO_STORE['Cache-Control'])
  return Response.json(data, { ...init, headers })
}

export function errorResponse(error: HttpError): Response {
  const body: ApiErrorBody = { error: { code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) } }
  return json(body, { status: error.status })
}

export const badRequest = (message: string, details?: Record<string, unknown>) => new HttpError(400, 'invalid_request', message, details)
export const notFound = (message = 'We couldn’t find that.') => new HttpError(404, 'not_found', message)
export const forbidden = (message = 'You can’t change that.') => new HttpError(403, 'forbidden', message)

const MAX_BODY_BYTES = 64 * 1024

/** Parses a JSON object body (at most 64 KB unless a route allows more). Anything else is a 400. */
export async function readJsonObject(request: Request, maxBytes = MAX_BODY_BYTES): Promise<Record<string, unknown>> {
  const contentType = request.headers.get('Content-Type') ?? ''
  if (!contentType.toLowerCase().startsWith('application/json')) {
    throw new HttpError(415, 'invalid_request', 'Requests must be JSON.')
  }
  const length = Number(request.headers.get('Content-Length') ?? '0')
  if (length > maxBytes) throw badRequest('That request is too large.')
  let text: string
  try {
    text = await request.text()
  } catch {
    throw badRequest('That request could not be read.')
  }
  if (text.length > maxBytes) throw badRequest('That request is too large.')
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw badRequest('That request was not valid JSON.')
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw badRequest('That request was not valid JSON.')
  return value as Record<string, unknown>
}
