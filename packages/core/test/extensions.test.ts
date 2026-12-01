import { describe, expect, it } from 'vitest'
import {
  createConfig,
  mainnet,
  mock,
  connect,
  disconnect,
  getAccount,
  custom,
  embeddedWallet,
  executeSwap,
  getSwapQuote,
  lifi,
  NotAuthenticatedError,
  coinbaseOnramp,
  type EmbeddedWalletProvider,
  type EIP1193Provider,
} from '@qora/core'
import { encodeAbiParameters, decodeFunctionData, parseAbi, type Hex } from '@qora/utils'

const A = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed' as const
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' as const
const SPENDER = '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE' as const

describe('embedded wallet (email/social) interface', () => {
  it('requires login, then connects through the vendor EIP-1193 provider; logout on disconnect', async () => {
    let authed = false
    let otp = ''
    const signer: EIP1193Provider = {
      async request({ method }: { method: string }) {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return authed ? [A] : []
        if (method === 'eth_chainId') return '0x1'
        throw new Error(method)
      },
      on() {},
      removeListener() {},
    } as unknown as EIP1193Provider
    const vendor: EmbeddedWalletProvider = {
      id: 'demoAuth',
      name: 'Demo Auth',
      methods: ['email', 'google'],
      async login({ method, email }) {
        if (method === 'email') {
          otp = '123456'
          return { status: 'otp_sent', to: email! }
        }
        return { status: 'redirecting' }
      },
      async verifyOtp({ code }) {
        if (code !== otp) throw new Error('bad code')
        authed = true
      },
      isAuthenticated: async () => authed,
      getProvider: async () => signer,
      logout: async () => {
        authed = false
      },
    }
    const config = createConfig({ chains: [mainnet], connectors: [embeddedWallet(vendor)], storage: null, multiInjectedProviderDiscovery: false })
    const c = config.connectors[0]!
    expect(c.type).toBe('embedded')
    await expect(connect(config, { connector: c })).rejects.toBeInstanceOf(NotAuthenticatedError)
    expect(await vendor.login({ method: 'email', email: 'a@b.c' })).toEqual({ status: 'otp_sent', to: 'a@b.c' })
    await vendor.verifyOtp!({ code: '123456' })
    await connect(config, { connector: c })
    expect(getAccount(config).address).toBe(A)
    await disconnect(config)
    expect(authed).toBe(false)
  })
})

describe('swap interface', () => {
  it('approves exactly when allowance is short, then sends the quote tx', async () => {
    const sent: { to: string; data?: string; value?: string }[] = []
    const config = createConfig({
      chains: [mainnet],
      transports: {
        1: custom({
          async request({ method }: { method: string }) {
            if (method === 'eth_call') return encodeAbiParameters([{ type: 'uint256' }], [5n])
            if (method === 'eth_getTransactionReceipt')
              return {
                status: '0x1',
                blockNumber: '0x1',
                transactionHash: '0x01',
                logs: [],
                gasUsed: '0x1',
                cumulativeGasUsed: '0x1',
                effectiveGasPrice: '0x1',
                type: '0x2',
                from: A,
                to: USDC,
                blockHash: '0x02',
                transactionIndex: '0x0',
                contractAddress: null,
                logsBloom: '0x',
              }
            throw new Error(method)
          },
        }),
      },
      connectors: [
        mock({ accounts: [A], handlers: { eth_sendTransaction: ([tx]: [{ to: string }]) => (sent.push(tx), `0x${String(sent.length).padStart(64, '0')}`) } }),
      ],
      storage: null,
      multiInjectedProviderDiscovery: false,
    })
    await connect(config, { connector: config.connectors[0]! })
    const provider = {
      id: 'fake',
      name: 'Fake',
      getQuote: async (r: any) => ({
        provider: 'fake',
        chainId: 1,
        toChainId: 1,
        sellToken: r.sellToken,
        buyToken: r.buyToken,
        sellAmount: r.sellAmount,
        buyAmount: 99n,
        minBuyAmount: 98n,
        allowanceTarget: SPENDER,
        tx: { to: SPENDER, data: '0xdeadbeef' as Hex, value: 0n },
      }),
    }
    const quote = await getSwapQuote(config, provider, { sellToken: USDC, buyToken: '0x0000000000000000000000000000000000000000', sellAmount: 100n })
    const r = await executeSwap(config, { quote })
    expect(r.approvalHash).toBeDefined()
    expect(sent).toHaveLength(2)
    const approve = decodeFunctionData({ abi: parseAbi(['function approve(address spender, uint256 amount)']), data: sent[0]!.data as Hex })
    expect(approve.args).toEqual([SPENDER, 100n])
    expect(sent[1]!.data).toBe('0xdeadbeef')
    await expect(executeSwap(config, { quote: { ...quote, expiresAt: 1 } })).rejects.toThrow(/expired/)
  })

  it('LI.FI adapter maps the quote response', async () => {
    const fetch = (async (url: string) => {
      expect(url).toContain('fromChain=8453')
      expect(url).toContain('slippage=0.01')
      return {
        ok: true,
        json: async () => ({
          tool: 'sushiswap',
          action: { fromAmount: '1000' },
          estimate: { toAmount: '17', toAmountMin: '16', approvalAddress: SPENDER },
          transactionRequest: { to: SPENDER, data: '0xab', value: '0x0', gasLimit: '0x5208' },
        }),
      }
    }) as unknown as typeof globalThis.fetch
    const q = await lifi({ fetch }).getQuote({
      chainId: 8453,
      sellToken: USDC,
      buyToken: '0x0000000000000000000000000000000000000000',
      sellAmount: 1000n,
      taker: A,
      slippageBps: 100,
    })
    expect(q).toMatchObject({ route: 'sushiswap', buyAmount: 17n, minBuyAmount: 16n, allowanceTarget: SPENDER, tx: { gas: 21000n, value: 0n } })
  })
})

describe('on-ramp interface', () => {
  it('Coinbase Onramp builds a session-token URL from your backend', async () => {
    const url = await coinbaseOnramp({ getSessionToken: async () => 'tok' }).getUrl({ address: A, chainId: 8453, asset: 'USDC', fiatAmount: 50 })
    expect(url).toBe('https://pay.coinbase.com/buy/select-asset?sessionToken=tok&defaultAsset=USDC&presetFiatAmount=50')
  })
})
