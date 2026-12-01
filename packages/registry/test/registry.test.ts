import { describe, expect, it } from 'vitest'
import { wallets, findWallet, loadRegistry, mergeWallets, walletImageUrl } from '@qora/registry'

describe('registry', () => {
  it('has unique ids and finds by rdns', () => {
    expect(new Set(wallets.map((w) => w.id)).size).toBe(wallets.length)
    expect(findWallet('io.metamask')?.name).toBe('MetaMask')
  })
  it('loads remote JSON and merges', async () => {
    const fetch = (async () => ({
      json: async () => ({
        version: 1,
        wallets: [
          { id: 'new', name: 'New' },
          { id: 'metamask', name: 'MM' },
        ],
      }),
    })) as unknown as typeof globalThis.fetch
    const list = await loadRegistry('https://x', { fetch })
    expect(findWallet('new', list)?.name).toBe('New')
    expect(findWallet('metamask', list)?.rdns).toBe('io.metamask')
    expect(mergeWallets([], []).length).toBe(0)
  })
  it('falls back on failure', async () => {
    const fetch = (async () => {
      throw new Error('offline')
    }) as unknown as typeof globalThis.fetch
    expect((await loadRegistry('https://x', { fetch })).length).toBe(wallets.length)
  })
  it('every wallet has an official remote logo id; URLs need a projectId', () => {
    for (const w of wallets) expect(w.imageId, w.id).toMatch(/^[0-9a-f-]{36}$/)
    const mm = findWallet('metamask')!
    expect(walletImageUrl(mm)).toBeUndefined()
    expect(walletImageUrl(mm, { projectId: 'p', size: 'sm' })).toBe(`https://explorer-api.walletconnect.com/v3/logo/sm/${mm.imageId}?projectId=p`)
    expect(walletImageUrl({ icon: 'data:image/png;base64,AA', imageId: 'x' }, { projectId: 'p' })).toBe('data:image/png;base64,AA')
  })
})
