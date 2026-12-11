/**
 * Removes the demo household made by scripts/seed-demo.ts: its two people and
 * everything of theirs (copies, reading history, notes, shelves, loans…). Shared
 * book records (editions, works, authors) stay, as they do when anyone removes a
 * book: they're public catalogue data other households may use.
 *
 *   node --experimental-strip-types scripts/remove-demo.ts --remote
 */
import { parseArgs } from 'node:util'
import { executeSql, fail, sql } from './lib/accounts.ts'

const DEMO_HOUSEHOLD = '0de30000-0000-4000-8000-000000000001'
const DEMO_USERS = ['0de30000-0000-4000-8000-000000000002', '0de30000-0000-4000-8000-000000000003']

const { values } = parseArgs({ args: process.argv.slice(2), options: { local: { type: 'boolean', default: false }, remote: { type: 'boolean', default: false } } })
if (values.local === values.remote) fail('Add --local or --remote.')
const users = DEMO_USERS.map(sql).join(', ')

executeSql(
  `DELETE FROM library_items WHERE household_id = ${sql(DEMO_HOUSEHOLD)};
DELETE FROM users WHERE id IN (${users}) AND household_id = ${sql(DEMO_HOUSEHOLD)};
DELETE FROM households WHERE id = ${sql(DEMO_HOUSEHOLD)};
DELETE FROM rate_limits WHERE key LIKE '%' || ${sql(DEMO_USERS[0]!)} || '%' OR key LIKE '%' || ${sql(DEMO_USERS[1]!)} || '%';
`,
  values.local ? '--local' : '--remote',
)
console.log('\n  ✓ The demo household is gone.\n')
