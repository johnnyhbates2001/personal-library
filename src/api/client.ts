import type { ApiErrorBody, ApiErrorCode } from '../../shared/api'

export type ClientErrorCode = ApiErrorCode | 'offline'

export class ApiError extends Error {
  readonly status: number
  readonly code: ClientErrorCode
  readonly details?: Record<string, unknown>

  constructor(status: number, code: ClientErrorCode, message: string, details?: Record<string, unknown>) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

export const OFFLINE_MESSAGE = 'You’re offline. Connect to the internet to make changes.'

/** Notified whenever the server says the session is gone, so the app can show
 *  the sign-in screen. */
let onUnauthorized: (() => void) | null = null
export function setUnauthorizedHandler(handler: (() => void) | null) {
  onUnauthorized = handler
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const isWrite = method !== 'GET'
  if (isWrite && typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ApiError(0, 'offline', OFFLINE_MESSAGE)
  }
  let response: Response
  try {
    response = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'offline', isWrite ? OFFLINE_MESSAGE : 'You’re offline. Showing what was saved on this phone.')
  }

  const data: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const error = (data as ApiErrorBody | null)?.error
    if (response.status === 401 && path !== '/auth/login') onUnauthorized?.()
    throw new ApiError(
      response.status,
      error?.code ?? 'internal',
      error?.message ?? 'Something went wrong. Please try again.',
      error?.details,
    )
  }
  return data as T
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body ?? {}),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body ?? {}),
  delete: <T>(path: string) => request<T>('DELETE', path),
}

export function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Something went wrong. Please try again.'
}
