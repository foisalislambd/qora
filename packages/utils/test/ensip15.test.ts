import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { ensBeautify, ensNormalize, ensSplit, isNormalized } from '@qora/utils/ensip15'
import { namehash } from '@qora/utils'

describe('ENSIP-15 normalisation', () => {
  it('passes the official ens-normalize conformance suite', () => {
    // validate/tests.json from adraffy/ens-normalize.js (MIT), gzipped.
    const { tests, version } = JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/ensip15-tests.json.gz', import.meta.url))).toString('utf8')) as {
      version: string
      tests: { name: string; norm?: string; error?: boolean }[]
    }
    const failures: string[] = []
    for (const t of tests) {
      let got: string | undefined
      try {
        got = ensNormalize(t.name)
      } catch {}
      const ok = t.error ? got === undefined : got === (t.norm ?? t.name)
      if (!ok && failures.length < 10) failures.push(JSON.stringify({ name: t.name, expected: t.error ? 'error' : (t.norm ?? t.name), got }))
    }
    expect(tests.length).toBeGreaterThan(30000)
    expect(failures, `suite ${version}`).toEqual([])
  })

  it('examples from the spec', () => {
    expect(ensNormalize('_$A')).toBe('_$a')
    expect(ensNormalize('E\uFE0E\u0303')).toBe('ẽ')
    expect(ensNormalize('A💩\uFE0E\uFE0Eb')).toBe('a💩b')
    expect(ensNormalize('a™\uFE0F')).toBe('atm')
    expect(() => ensNormalize('nı̇ck')).toThrow(/disallowed/)
    expect(() => ensNormalize('xn--abc')).toThrow(/label extension/)
    expect(() => ensNormalize('abc_')).toThrow(/underscore/)
    expect(() => ensNormalize('0х')).toThrow(/confusable/) // Cyrillic ha
    expect(ensSplit('vitalik.eth').map((l) => l.type)).toEqual(['ASCII', 'ASCII'])
    expect(ensBeautify('1⃣2⃣.eth')).toBe('1️⃣2️⃣.eth')
    expect(isNormalized('Nick.eth')).toBe(false)
    expect(namehash(ensNormalize('Nick.ETH'))).toBe('0x05a67c0ee82964c4f7394cdd47fee7f4d9503a23c09c38341779ea012afe6e00')
  })
})
