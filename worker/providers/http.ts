/** A provider was unreachable or answered with an error (not "no such book"). */
export class ProviderError extends Error {}

export interface ProviderContext {
  userAgent: string
  googleApiKey?: string
}

/**
 * GET a JSON document with a timeout. Returns null on 404 (the provider has no such
 * record) and throws ProviderError for anything else that isn't a 2xx response.
 */
export async function getJson(url: string, ctx: ProviderContext, timeoutMs = 6000): Promise<unknown | null> {
  let response: Response
  try {
    response = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': ctx.userAgent },
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'follow',
    })
  } catch (error) {
    throw new ProviderError(`Request failed: ${new URL(url).hostname}`, { cause: error })
  }
  if (response.status === 404) return null
  if (!response.ok) throw new ProviderError(`${new URL(url).hostname} returned ${response.status}`)
  try {
    return await response.json()
  } catch (error) {
    throw new ProviderError(`${new URL(url).hostname} returned invalid JSON`, { cause: error })
  }
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}
