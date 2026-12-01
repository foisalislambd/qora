import { expect, it } from 'vitest'
import { effectScope, nextTick } from 'vue'
import { createConfig, mainnet, mock, memoryStorage } from '@qora/core'
import { useAccount, useConnect } from '@qora/vue'

it('vue composables are reactive', async () => {
  const config = createConfig({
    chains: [mainnet],
    connectors: [mock({ accounts: ['0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed'] })],
    storage: memoryStorage(),
    multiInjectedProviderDiscovery: false,
  })
  const scope = effectScope()
  await scope.run(async () => {
    const account = useAccount(config)
    const { connect, connectors } = useConnect(config)
    expect(account.value.isConnected).toBe(false)
    await connect({ connector: connectors[0]! })
    await nextTick()
    expect(account.value.address).toBe('0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed')
  })
  scope.stop()
})
