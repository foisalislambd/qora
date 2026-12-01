/** Live mainnet ENS checks (Universal Resolver + CCIP-Read). Opt-in: `pnpm test:live`. */
import { describe, expect, it } from 'vitest'
import { createConfig, mainnet, getEnsAddress, getEnsName, getEnsText, toCoinType, base } from '@qora/core'
import { ensNormalize } from '@qora/utils/ensip15'

describe('live: ENS on mainnet', () => {
  const config = createConfig({ chains: [mainnet], storage: null, multiInjectedProviderDiscovery: false })
  it('forward, reverse, text, CCIP-Read names', { timeout: 60_000 }, async () => {
    const v = await getEnsAddress(config, { name: ensNormalize('Vitalik.eth') })
    expect(v).toBe('0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045')
    expect(await getEnsName(config, { address: v! })).toBe('vitalik.eth')
    expect(await getEnsText(config, { name: 'nick.eth', key: 'com.twitter' })).toBeTruthy()
    // Off-chain / L2 names resolved through EIP-3668 gateways:
    expect(await getEnsAddress(config, { name: 'jesse.base.eth' })).toMatch(/^0x[0-9a-fA-F]{40}$/)
    expect(await getEnsAddress(config, { name: 'jesse.base.eth', coinType: toCoinType(base.id) })).toMatch(/^0x[0-9a-fA-F]{40}$/)
    expect(await getEnsAddress(config, { name: 'qora-does-not-exist-7f3a9.eth' })).toBeNull()
  })
})
