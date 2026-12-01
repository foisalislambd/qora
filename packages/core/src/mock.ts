import { type Address, getAddress, numberToHex, hexToNumber } from '@qora/utils'
import { ChainNotConfiguredError, UserRejectedRequestError } from './errors.js'
import { type CreateConnectorFn, type EIP1193Provider, createConnector } from './types.js'

export interface MockOptions {
  accounts: readonly Address[]
  chainId?: number
  /** Override or add JSON-RPC handlers (e.g. personal_sign). */
  handlers?: Record<string, (params: any) => unknown | Promise<unknown>>
  /** Simulate the user rejecting the connection. */
  rejectConnect?: boolean
  id?: string
  name?: string
}

/** In-memory connector for tests, demos and Storybook. */
export function mock(opts: MockOptions): CreateConnectorFn {
  return createConnector(({ chains, emitter, storage }) => {
    let chainId = opts.chainId ?? chains[0].id
    let connected = false
    const accounts = opts.accounts.map((a) => getAddress(a))
    const id = opts.id ?? 'mock'
    const provider: EIP1193Provider = {
      async request({ method, params }) {
        const h = opts.handlers?.[method]
        if (h) return h(params)
        switch (method) {
          case 'eth_requestAccounts':
            if (opts.rejectConnect) throw new UserRejectedRequestError()
            connected = true
            return accounts
          case 'eth_accounts':
            return connected ? accounts : []
          case 'eth_chainId':
            return numberToHex(chainId)
          case 'wallet_switchEthereumChain': {
            const next = hexToNumber((params as [{ chainId: `0x${string}` }])[0].chainId)
            if (!chains.some((c) => c.id === next)) throw Object.assign(new Error('Unrecognized chain'), { code: 4902 })
            chainId = next
            return null
          }
          default:
            throw Object.assign(new Error(`mock: ${method} not supported`), { code: 4200 })
        }
      },
    }
    return {
      id,
      name: opts.name ?? 'Mock Wallet',
      type: 'mock',
      installed: true,
      async connect({ chainId: want, isReconnecting } = {}) {
        if (!isReconnecting) await provider.request({ method: 'eth_requestAccounts' })
        connected = true
        await storage.setItem(`${id}.connected`, true)
        if (want && want !== chainId) {
          if (!chains.some((c) => c.id === want)) throw new ChainNotConfiguredError(want)
          chainId = want
        }
        return { accounts, chainId }
      },
      async disconnect() {
        connected = false
        await storage.removeItem(`${id}.connected`)
      },
      getAccounts: async () => (connected ? accounts : []),
      getChainId: async () => chainId,
      getProvider: async () => provider,
      isAuthorized: async () => !!(await storage.getItem(`${id}.connected`)),
      async switchChain({ chainId: next }) {
        const chain = chains.find((c) => c.id === next)
        if (!chain) throw new ChainNotConfiguredError(next)
        await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: numberToHex(next) }] })
        emitter.emit('change', { chainId: next })
        return chain
      },
    }
  })
}
