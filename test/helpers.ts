import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test'
import worker from '../worker/index'
import { createSession } from '../worker/lib/auth'
import { hashPassword } from '../worker/lib/password'
import { newId } from '../worker/lib/ids'
import { saveEdition, type NewEditionInput } from '../worker/db/editions'

export const ORIGIN = 'https://folio.test'
export const PASSWORD = 'correct horse battery staple'

export async function createHousehold(name = 'Home'): Promise<string> {
  const id = newId()
  await env.DB.prepare('INSERT INTO households (id, name, created_at) VALUES (?, ?, ?)').bind(id, name, Date.now()).run()
  return id
}

export interface TestUser {
  id: string
  username: string
  householdId: string
  cookie: string
}

let passwordHash: Awaited<ReturnType<typeof hashPassword>> | null = null

export async function createUser(username: string, householdId: string): Promise<TestUser> {
  passwordHash ??= await hashPassword(PASSWORD)
  const id = newId()
  const now = Date.now()
  await env.DB.prepare(
    `INSERT INTO users (id, household_id, username, display_name, password_hash, password_salt, password_iterations, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, householdId, username, username[0].toUpperCase() + username.slice(1), passwordHash.hash, passwordHash.salt, passwordHash.iterations, now, now)
    .run()
  const token = await createSession(env, id)
  return { id, username, householdId, cookie: `folio_session=${token}` }
}

/** Two people sharing a home, plus a stranger in another household. */
export async function createWorld() {
  const home = await createHousehold('Home')
  const alex = await createUser('alex', home)
  const sam = await createUser('sam', home)
  const elsewhere = await createHousehold('Elsewhere')
  const eve = await createUser('eve', elsewhere)
  return { home, alex, sam, eve }
}

export interface ApiResult<T = any> {
  status: number
  body: T
  headers: Headers
}

export async function api<T = any>(
  user: TestUser | null,
  method: string,
  path: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {},
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = { Origin: ORIGIN, ...extraHeaders }
  if (user) headers.Cookie = user.cookie
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const request = new Request(`${ORIGIN}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const ctx = createExecutionContext()
  const response = await worker.fetch(request as Request<unknown, IncomingRequestCfProperties>, env, ctx)
  await waitOnExecutionContext(ctx)
  const text = await response.text()
  return { status: response.status, body: text ? JSON.parse(text) : null, headers: response.headers }
}

let isbnCounter = 0

/** Stores an edition directly (no provider calls). */
export async function seedEdition(overrides: Partial<NewEditionInput> = {}): Promise<string> {
  isbnCounter++
  return saveEdition(env.DB, {
    source: 'openlibrary',
    isbn13: null,
    isbn10: null,
    title: `Book ${isbnCounter}`,
    subtitle: null,
    authors: [{ name: 'Test Author', openLibraryId: null }],
    publisher: null,
    publishedDate: null,
    pageCount: null,
    description: null,
    language: null,
    editionName: null,
    physicalFormat: null,
    coverUrl: null,
    openLibraryEditionId: null,
    openLibraryWorkId: null,
    workTitle: null,
    googleVolumeId: null,
    ...overrides,
  })
}

/** Replaces global fetch for provider calls, routing by URL prefix (unmatched URLs
 *  get a 404). Returns the list of URLs requested. */
export function stubFetch(routes: Record<string, unknown | ((url: URL) => Response)>): { calls: string[]; restore: () => void } {
  const original = globalThis.fetch
  const calls: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input.toString())
    calls.push(url.toString())
    // Later routes win, so callers can spread defaults and then override some.
    for (const [prefix, handler] of Object.entries(routes).reverse()) {
      if (`${url.origin}${url.pathname}`.startsWith(prefix)) {
        return typeof handler === 'function' ? (handler as (u: URL) => Response)(url) : Response.json(handler)
      }
    }
    return new Response('Not found', { status: 404 })
  }) as typeof fetch
  return { calls, restore: () => (globalThis.fetch = original) }
}
