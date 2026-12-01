import { describe, expect, it } from 'vitest'
import { createConfig, mainnet, mock, memoryStorage, getAccount, createConnector } from '@qora/core'
import { createController, deepLink, getMessages } from '@qora/ui'

describe('headless controller', () => {
  it('orders wallets, includes registry wallets via WalletConnect, connects', async () => {
    const fakeWc = createConnector(({ emitter }) => ({
      id: 'walletConnect',
      name: 'WalletConnect',
      type: 'walletConnect',
      async connect() {
        emitter.emit('message', { type: 'display_uri', data: 'wc:abc@2?relay-protocol=irn&symKey=' + '1'.repeat(64) })
        return { accounts: ['0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed'], chainId: 1 }
      },
      async disconnect() {},
      getAccounts: async () => [],
      getChainId: async () => 1,
      getProvider: async () => ({ request: async () => null }),
      isAuthorized: async () => false,
    }))
    const config = createConfig({
      chains: [mainnet],
      connectors: [fakeWc, mock({ accounts: ['0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed'] })],
      storage: memoryStorage(),
      multiInjectedProviderDiscovery: false,
    })
    const ctl = createController(config, { featuredWalletIds: ['rainbow'] })
    const opts = ctl.getWalletOptions()
    expect(opts[0]!.id).toBe('mock') // installed first
    expect(opts[1]!.id).toBe('rainbow') // featured next
    expect(opts.at(-1)!.id).toBe('walletConnect')
    expect(opts.some((o) => o.id === 'metamask' && o.kind === 'walletConnect')).toBe(true)
    expect(opts.find((o) => o.id === 'metamask')!.icon).toBeUndefined() // no projectId → monogram
    const withImgs = createController(config, { walletImages: { projectId: 'demo' } }).getWalletOptions()
    expect(withImgs.find((o) => o.id === 'metamask')!.icon).toMatch(/^https:\/\/explorer-api\.walletconnect\.com\/v3\/logo\/md\/.+\?projectId=demo$/)
    expect(
      createController(config, { walletImages: false })
        .getWalletOptions()
        .find((o) => o.id === 'rainbow')!.icon,
    ).toBeUndefined()

    const uris: (string | undefined)[] = []
    ctl.subscribe((s) => uris.push(s.uri))
    ctl.open()
    await ctl.connectWallet(opts.find((o) => o.id === 'trust')!)
    expect(uris.some((u) => u?.startsWith('wc:'))).toBe(true)
    expect(getAccount(config).isConnected).toBe(true)
    expect(ctl.getState()).toMatchObject({ open: false, view: 'account' })
  })
  it('deep links & i18n', () => {
    expect(deepLink({ id: 't', name: 'T', mobile: { native: 'trust://' } }, 'wc:x')).toBe('trust://wc?uri=wc%3Ax')
    expect(getMessages('bn').connectWallet).toBe('ওয়ালেট সংযুক্ত করুন')
    expect(getMessages('en', { connectWallet: 'Sign in' }).connectWallet).toBe('Sign in')
  })
})
