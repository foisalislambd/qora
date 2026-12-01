import { describe, expect, it } from 'vitest'

describe('@qora/solana (Wallet Standard)', () => {
  it('registers wallets via the standard events, connects and signs', async () => {
    const target = new EventTarget()
    ;(globalThis as any).window = target
    try {
      const { createSolanaConfig, getWallets, formatSol, toBase58 } = await import('@qora/solana')
      const account = {
        address: '11111111111111111111111111111111',
        publicKey: new Uint8Array(32),
        chains: ['solana:mainnet'],
        features: ['solana:signMessage'],
      } as const
      const wallet = {
        version: '1.0.0',
        name: 'TestSol',
        icon: 'data:image/svg+xml;base64,AA==',
        chains: ['solana:mainnet'],
        accounts: [account],
        features: {
          'standard:connect': { version: '1.0.0', connect: async () => ({ accounts: [account] }) },
          'standard:disconnect': { version: '1.0.0', disconnect: async () => {} },
          'standard:events': { version: '1.0.0', on: () => () => {} },
          'solana:signMessage': {
            version: '1.0.0',
            signMessage: async ({ message }: { message: Uint8Array }) => [{ signedMessage: message, signature: new Uint8Array([1, 2, 3]) }],
          },
        },
      }
      const config = createSolanaConfig({ autoConnect: false })
      getWallets()
      // A wallet loading after the app dispatches register-wallet with a callback.
      target.dispatchEvent(Object.assign(new Event('wallet-standard:register-wallet'), { detail: (api: any) => api.register(wallet) }))
      expect(config.getState().wallets.map((w) => w.name)).toEqual(['TestSol'])
      await config.connect('TestSol')
      expect(config.getState()).toMatchObject({ status: 'connected', account: { address: account.address } })
      const sig = await config.signMessage('hello')
      expect(sig.signatureBase58).toBe(toBase58(new Uint8Array([1, 2, 3])))
      await config.disconnect()
      expect(config.getState().status).toBe('disconnected')
      expect(formatSol(1_500_000_000n)).toBe('1.5')
    } finally {
      delete (globalThis as any).window
    }
  })
})
