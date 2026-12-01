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
  test: { include: ['packages/*/test/**/*.test.ts'], environment: 'node', testTimeout: 20000 },
})
