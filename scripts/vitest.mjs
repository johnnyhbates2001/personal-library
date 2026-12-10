// Runs Vitest from a working directory whose Windows drive letter is upper-case.
//
// VS Code terminals on Windows often start in "c:\..." while Node resolves modules
// as "C:\...". Vitest then loads two copies of itself and every test file fails with
// "Cannot read properties of undefined (reading 'config')". Normalising the drive
// letter before starting Vitest avoids that. Elsewhere this is a plain passthrough.
import { spawnSync } from 'node:child_process'
import path from 'node:path'

const cwd = process.cwd().replace(/^[a-z]:/, (drive) => drive.toUpperCase())
const vitestBin = path.join(cwd, 'node_modules', 'vitest', 'vitest.mjs')
const result = spawnSync(process.execPath, [vitestBin, ...process.argv.slice(2)], { cwd, stdio: 'inherit' })
process.exit(result.status ?? 1)
