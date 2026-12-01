import { defineConfig } from 'vitest/config'
import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'

const alias = Object.fromEntries(
  readdirSync(resolve(__dirname, 'packages')).map((p) => [
    `@qora/${p}`,
    resolve(__dirname, `packages/${p}/src/index.ts`),
  ]),
)

export default defineConfig({
  resolve: { alias },
  test: {
    include: process.env.QORA_LIVE ? ['packages/*/test/**/live-*.test.ts'] : ['packages/*/test/**/*.test.ts'],
    exclude: process.env.QORA_LIVE ? [] : ['**/live-*.test.ts', '**/node_modules/**'],
    environment: 'node',
    testTimeout: 20000,
  },
})
