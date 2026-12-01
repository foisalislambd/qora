import {
  ChainNotConfiguredError,
  ProviderNotFoundError,
  UserRejectedRequestError,
  createConnector,
  type CreateConnectorFn,
  type EIP1193Provider,
  isUserRejection,
} from '@qora/core'
import { getAddress, numberToHex } from '@qora/utils'
import { EthereumProvider, type KeyValueStorage, type Metadata } from '@qora/walletconnect'

export interface WalletConnectOptions {
  /** Project id from dashboard.reown.com (required by the public relay). */
  projectId: string
  /** Relay URL — point at your own @qora/relay later. Default `wss://relay.walletconnect.org`. */
  relayUrl?: string
  metadata?: Metadata
  /** Storage for keys/sessions (defaults to localStorage). */
  storage?: KeyValueStorage
  /** Chains the wallet must support. Leave empty for maximum wallet compatibility. */
  requiredChains?: number[]
}

/** WalletConnect v2 connector powered by qora's own protocol client. Emits `message: display_uri`. */
export function walletConnect(opts: WalletConnectOptions): CreateConnectorFn {
  return createConnector(({ chains, emitter }) => {
    let provider: EthereumProvider | undefined
    let init: Promise<EthereumProvider> | undefined
    let bound = false

    const metadata: Metadata = opts.metadata ?? {
      name: typeof document !== 'undefined' ? document.title || 'dApp' : 'dApp',
      description: '',
      url: typeof location !== 'undefined' ? location.origin : 'https://localhost',
      icons: [],
    }

    async function getProvider(): Promise<EthereumProvider> {
      if (provider) return provider
      init ??= EthereumProvider.init({
        projectId: opts.projectId,
        relayUrl: opts.relayUrl,
        metadata,
        storage: opts.storage,
        chains: opts.requiredChains,
        optionalChains: chains.map((c) => c.id),
        rpcMap: Object.fromEntries(chains.map((c) => [c.id, c.rpcUrls.default.http[0]!])),
      }).then((p) => (provider = p))
      return init
    }

    function bind(p: EthereumProvider) {
      if (bound) return
      bound = true
      p.on('display_uri', (uri: string) => emitter.emit('message', { type: 'display_uri', data: uri }))
      p.on('accountsChanged', (a: string[]) => (a.length ? emitter.emit('change', { accounts: a.map((x) => getAddress(x)) }) : emitter.emit('disconnect')))
      p.on('chainChanged', (id: string) => emitter.emit('change', { chainId: parseInt(id, 16) }))
      p.on('disconnect', () => emitter.emit('disconnect'))
    }

    const self = {
      id: 'walletConnect',
      name: 'WalletConnect',
      type: 'walletConnect',
      projectId: opts.projectId,
      icon: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA0OCA0OCI+PHJlY3Qgd2lkdGg9IjQ4IiBoZWlnaHQ9IjQ4IiByeD0iMTIiIGZpbGw9IiMzMzk2ZmYiLz48cGF0aCBkPSJNMTQuNiAxOC42YzUuMi01IDEzLjYtNSAxOC44IDBsLjYuNmEuNy43IDAgMCAxIDAgMWwtMi4xIDJhLjMuMyAwIDAgMS0uNSAwbC0uOS0uOGMtMy42LTMuNS05LjUtMy41LTEzLjEgMGwtMSAuOWEuMy4zIDAgMCAxLS40IDBsLTIuMS0yYS43LjcgMCAwIDEgMC0xem0yMy4yIDQuMyAxLjkgMS44YS43LjcgMCAwIDEgMCAxbC04LjQgOC4yYS43LjcgMCAwIDEtMSAwbC02LTUuOGEuMi4yIDAgMCAwLS4zIDBsLTUuOSA1LjhhLjcuNyAwIDAgMS0xIDBsLTguNC04LjJhLjcuNyAwIDAgMSAwLTFsMS45LTEuOGEuNy43IDAgMCAxIDEgMGw2IDUuOGEuMi4yIDAgMCAwIC4yIDBsNi01LjhhLjcuNyAwIDAgMSAxIDBsNiA1LjhhLjIuMiAwIDAgMCAuMyAwbDYtNS44YS43LjcgMCAwIDEgMSAweiIgZmlsbD0iI2ZmZiIvPjwvc3ZnPg==',
      installed: false,
      async connect({ chainId, isReconnecting }: { chainId?: number; isReconnecting?: boolean } = {}) {
        const p = await getProvider()
        bind(p)
        try {
          if (!p.session) {
            if (isReconnecting) throw new ProviderNotFoundError('WalletConnect session')
            await p.connect()
          }
        } catch (e) {
          if (isUserRejection(e)) throw new UserRejectedRequestError(e)
          throw e
        }
        let current = p.chainId
        if (chainId && chainId !== current) current = (await self.switchChain({ chainId })).id
        return { accounts: p.accounts.map((a) => getAddress(a)), chainId: current }
      },
      async disconnect() {
        await (await getProvider()).disconnect()
      },
      async getAccounts() {
        return (await getProvider()).accounts.map((a) => getAddress(a))
      },
      async getChainId() {
        return (await getProvider()).chainId
      },
      getProvider: async () => (await getProvider()) as unknown as EIP1193Provider,
      async isAuthorized() {
        try {
          const p = await getProvider()
          if (p.session) bind(p)
          return !!p.session && p.accounts.length > 0
        } catch {
          return false
        }
      },
      async switchChain({ chainId }: { chainId: number }) {
        const chain = chains.find((c) => c.id === chainId)
        if (!chain) throw new ChainNotConfiguredError(chainId)
        const p = await getProvider()
        await p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: numberToHex(chainId) }] })
        emitter.emit('change', { chainId })
        return chain
      },
    }
    return self
  })
}
