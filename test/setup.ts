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

beforeEach(async () => {
  await env.DB.batch(TABLES.map((table) => env.DB.prepare(`DELETE FROM ${table}`)))
})
