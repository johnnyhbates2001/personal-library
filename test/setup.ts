import { applyD1Migrations, env } from 'cloudflare:test'
import { beforeEach } from 'vitest'

// Each test file gets a local D1 with the real migrations applied...
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS)

// ...and every test starts from empty tables (children before parents).
const TABLES = [
  'rate_limits',
  'sessions',
  'up_next_entries',
  'reading_states',
  'wishlist_items',
  'household_edition_overrides',
  'library_items',
  'edition_authors',
  'authors',
  'editions',
  'works',
  'isbn_misses',
  'users',
  'households',
]

// Tests never reach the real internet: background lookups (series, author
// countries) would otherwise call Wikidata and Open Library, making tests slow and
// flaky. Tests that need a provider stub fetch themselves (see stubFetch).
const offline = (async (input: RequestInfo | URL) => {
  const url = input instanceof Request ? input.url : input.toString()
  throw new TypeError(`No network in tests (requested ${url})`)
}) as typeof fetch

beforeEach(async () => {
  globalThis.fetch = offline
  await env.DB.batch(TABLES.map((table) => env.DB.prepare(`DELETE FROM ${table}`)))
})
