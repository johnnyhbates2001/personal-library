/**
 * Shared helpers for the account scripts. Passwords are typed at a hidden prompt,
 * hashed here with the same PBKDF2 settings the Worker uses, and only the hash is
 * sent to D1 (through Wrangler). Nothing secret is written to the repository.
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '../../worker/lib/password.ts'

export const DATABASE = 'folio-db'

export function fail(message: string): never {
  console.error(`\n  ✗ ${message}\n`)
  process.exit(1)
}

export function parseTarget(args: string[]) {
  return parseArgs({
    args,
    options: {
      username: { type: 'string' },
      name: { type: 'string' },
      join: { type: 'string' },
      household: { type: 'string' },
      local: { type: 'boolean', default: false },
      remote: { type: 'boolean', default: false },
    },
    strict: true,
  }).values
}

export function whereFlag(values: { local?: boolean; remote?: boolean }): '--local' | '--remote' {
  if (values.local === values.remote) fail('Say where the database is: add --local (development) or --remote (production).')
  return values.local ? '--local' : '--remote'
}

export const USERNAME = /^[a-zA-Z0-9_.-]{3,32}$/

/** SQL string literal. Inputs are also validated, but quote properly regardless. */
export function sql(value: string | number): string {
  return typeof value === 'number' ? String(value) : `'${value.replace(/'/g, "''")}'`
}

/** Prompts without echoing what's typed. */
export async function askHidden(prompt: string): Promise<string> {
  if (!process.stdin.isTTY) fail('Run this in an interactive terminal so the password can be typed privately.')
  process.stdout.write(prompt)
  const stdin = process.stdin
  stdin.setRawMode(true)
  stdin.resume()
  stdin.setEncoding('utf8')
  return new Promise((resolve) => {
    let input = ''
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false)
          stdin.pause()
          stdin.off('data', onData)
          process.stdout.write('\n')
          resolve(input)
          return
        }
        if (ch === '\u0003') {
          process.stdout.write('\n')
          process.exit(130)
        }
        if (ch === '\u007f' || ch === '\b') input = input.slice(0, -1)
        else input += ch
      }
    }
    stdin.on('data', onData)
  })
}

export async function askNewPassword(): Promise<string> {
  // For automation only: an environment variable can end up in shell history.
  const fromEnv = process.env.FOLIO_PASSWORD
  if (fromEnv !== undefined) {
    if (fromEnv.length < MIN_PASSWORD_LENGTH || fromEnv.length > MAX_PASSWORD_LENGTH) fail(`FOLIO_PASSWORD needs ${MIN_PASSWORD_LENGTH}–${MAX_PASSWORD_LENGTH} characters.`)
    return fromEnv
  }
  const password = await askHidden(`  Password (at least ${MIN_PASSWORD_LENGTH} characters): `)
  if (password.length < MIN_PASSWORD_LENGTH) fail(`Passwords need at least ${MIN_PASSWORD_LENGTH} characters.`)
  if (password.length > MAX_PASSWORD_LENGTH) fail('That password is too long.')
  const again = await askHidden('  Same password again: ')
  if (again !== password) fail('The passwords didn’t match.')
  return password
}

/** Runs SQL against D1 through Wrangler, via a temporary file that is always removed. */
export function executeSql(statements: string, where: '--local' | '--remote'): void {
  const dir = mkdtempSync(path.join(tmpdir(), 'folio-'))
  const file = path.join(dir, 'account.sql')
  try {
    writeFileSync(file, statements, { mode: 0o600 })
    const result = spawnSync('npx', ['wrangler', 'd1', 'execute', DATABASE, where, `--file=${file}`, '--yes'], {
      stdio: ['inherit', 'pipe', 'pipe'],
      shell: process.platform === 'win32',
      encoding: 'utf8',
    })
    if (result.status !== 0) {
      const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`
      if (/UNIQUE constraint failed: users.username/.test(output)) fail('That username is already taken.')
      if (/NOT NULL constraint failed: users.household_id/.test(output)) fail('No user with the --join username exists.')
      console.error(output)
      fail('Wrangler couldn’t run the update (see above).')
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
