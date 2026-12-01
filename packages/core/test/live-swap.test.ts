import { describe, expect, it } from 'vitest'
import { lifi } from '@qora/core'

// Opt-in (pnpm test:live): real LI.FI quote, ETH → USDC on Base. No transaction is sent.
describe('live LI.FI quote', () => {
  it('returns an executable route', async () => {
    const q = await lifi().getQuote({
      chainId: 8453,
      sellToken: '0x0000000000000000000000000000000000000000',
      buyToken: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      sellAmount: 10n ** 15n,
      taker: '0x2c7536E3605D9C16a7a3D7b1898e529396a65c23',
    })
    expect(q.buyAmount).toBeGreaterThan(0n)
    expect(q.minBuyAmount).toBeLessThanOrEqual(q.buyAmount)
    expect(q.tx.data.length).toBeGreaterThan(10)
    expect(q.allowanceTarget).toBeUndefined()
  }, 30_000)
})
