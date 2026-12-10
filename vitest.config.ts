import { defineConfig } from 'vitest/config'
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'

export default defineConfig(async () => {
  const migrations = await readD1Migrations('worker/migrations')

  return {
    test: {
      projects: [
        {
          test: {
            name: 'unit',
            include: ['shared/**/*.test.ts', 'src/**/*.test.ts'],
            environment: 'node',
          },
        },
        {
          plugins: [
            cloudflareTest({
              wrangler: { configPath: './wrangler.jsonc' },
              miniflare: { bindings: { TEST_MIGRATIONS: migrations } },
            }),
          ],
          test: {
            name: 'worker',
            include: ['worker/**/*.test.ts', 'test/**/*.test.ts'],
            setupFiles: ['./test/setup.ts'],
          },
        },
      ],
    },
  }
})
