/**
 * Creates a Folio account.
 *
 *   First person (creates the household):
 *     npm run user:create -- --username alex --name "Alex" --household "Our Books" --remote
 *
 *   Second person (joins the first person's household):
 *     npm run user:create -- --username sam --name "Sam" --join alex --remote
 *
 * Use --local instead of --remote for the development database.
 */
import { randomUUID } from 'node:crypto'
import { hashPassword } from '../worker/lib/password.ts'
import { askNewPassword, executeSql, fail, parseTarget, sql, USERNAME, whereFlag } from './lib/accounts.ts'

const values = parseTarget(process.argv.slice(2))
const where = whereFlag(values)
const username = values.username?.trim() ?? ''
if (!USERNAME.test(username)) fail('Choose a --username of 3–32 letters, numbers, dots, dashes or underscores.')
const displayName = (values.name ?? username).trim()
if (!displayName || displayName.length > 60) fail('--name should be 1–60 characters.')
if (values.join && values.household) fail('Use either --join (to share an existing household) or --household (to start a new one), not both.')
if (values.join && !USERNAME.test(values.join)) fail('--join should be the username of someone already in the household.')
const householdName = (values.household ?? 'Our Library').trim()
if (householdName.length > 60) fail('--household should be at most 60 characters.')

console.log(`\n  Creating ${username} in the ${where === '--remote' ? 'production' : 'local'} database.`)
const password = await askNewPassword()
const { hash, salt, iterations } = await hashPassword(password)
const now = Date.now()
const userId = randomUUID()

let statements = ''
let householdSql: string
if (values.join) {
  householdSql = `(SELECT household_id FROM users WHERE username = ${sql(values.join)} COLLATE NOCASE)`
} else {
  const householdId = randomUUID()
  statements += `INSERT INTO households (id, name, created_at) VALUES (${sql(householdId)}, ${sql(householdName)}, ${now});\n`
  householdSql = sql(householdId)
}
statements += `INSERT INTO users (id, household_id, username, display_name, password_hash, password_salt, password_iterations, created_at, updated_at)
VALUES (${sql(userId)}, ${householdSql}, ${sql(username)}, ${sql(displayName)}, ${sql(hash)}, ${sql(salt)}, ${iterations}, ${now}, ${now});\n`

executeSql(statements, where)
console.log(`\n  ✓ ${displayName} can now sign in as “${username}”.${values.join ? ` They share ${values.join}’s household.` : ''}\n`)
