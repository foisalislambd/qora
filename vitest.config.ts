import { defineConfig } from 'vitest/config'
import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'

const alias = [
  { find: '@qora/utils/ensip15', replacement: resolve(__dirname, 'packages/utils/src/ensip15/index.ts') },
  ...readdirSync(resolve(__dirname, 'packages')).map((p) => ({
    find: new RegExp(`^@qora/${p}$`),
    replacement: resolve(__dirname, `packages/${p}/src/index.ts`),
  })),
]

export default defineConfig({
  resolve: { alias },
  test: {
    include: process.env.QORA_LIVE ? ['packages/*/test/**/live-*.test.ts'] : ['packages/*/test/**/*.test.ts'],
    exclude: process.env.QORA_LIVE ? [] : ['**/live-*.test.ts', '**/node_modules/**'],
    environment: 'node',
    testTimeout: 20000,
  },
})
