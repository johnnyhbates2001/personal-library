/**
 * Sets a new password for an account and signs it out everywhere.
 *
 *   npm run user:reset-password -- --username sam --remote
 */
import { hashPassword } from '../worker/lib/password.ts'
import { askNewPassword, executeSql, fail, parseTarget, sql, USERNAME, whereFlag } from './lib/accounts.ts'

const values = parseTarget(process.argv.slice(2))
const where = whereFlag(values)
const username = values.username?.trim() ?? ''
if (!USERNAME.test(username)) fail('Give the --username whose password should change.')

console.log(`\n  New password for ${username} (${where === '--remote' ? 'production' : 'local'} database).`)
const { hash, salt, iterations } = await hashPassword(await askNewPassword())
const now = Date.now()
const user = `(SELECT id FROM users WHERE username = ${sql(username)} COLLATE NOCASE)`

executeSql(
  `UPDATE users SET password_hash = ${sql(hash)}, password_salt = ${sql(salt)}, password_iterations = ${iterations}, updated_at = ${now}
   WHERE username = ${sql(username)} COLLATE NOCASE;
DELETE FROM sessions WHERE user_id = ${user};\n`,
  where,
)
console.log(`\n  ✓ Password changed. ${username} has been signed out on every device.\n  (If nothing changed, check the username is right.)\n`)
