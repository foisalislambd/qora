import { defineConfig } from 'tsup'
export default defineConfig({
  entry: { index: 'src/index.ts', 'ensip15/index': 'src/ensip15/index.ts' },
  format: ['esm'],
  dts: true,
  clean: true,
  treeshake: true,
  target: 'es2022',
  external: [/^@qora\//, /^@noble\//, 'react', 'vue', 'svelte', /^svelte\//, /^node:/],
})
