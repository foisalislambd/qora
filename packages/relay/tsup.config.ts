import { defineConfig } from 'tsup'
export default defineConfig({
  entry: ['src/index.ts', 'src/cli.ts'],
  format: ['esm'],
  dts: true,
  clean: true,
  treeshake: true,
  target: 'es2022',
  external: [/^@qora\//, /^@noble\//, 'react', 'vue', 'svelte', /^svelte\//, /^node:/],
})
