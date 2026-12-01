import { expect, it } from 'vitest'
import { createConfig, mainnet, mock, memoryStorage } from '@qora/core'
import { createQoraStores } from '@qora/svelte'

it('svelte stores track account', async () => {
  const config = createConfig({
    chains: [mainnet],
    connectors: [mock({ accounts: ['0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed'] })],
    storage: memoryStorage(),
    multiInjectedProviderDiscovery: false,
  })
  const q = createQoraStores(config)
  const seen: string[] = []
  const off = q.account.subscribe((a) => seen.push(a.status))
  await q.connect(config.connectors[0]!)
  off()
  expect(seen).toEqual(['disconnected', 'connecting', 'connected'])
})
