import { type Address, getAddress, hexToNumber, numberToHex } from '@qora/utils'
import { toAddEthereumChainParameter } from './chains.js'
import { ChainNotConfiguredError, ProviderNotFoundError, SwitchChainError, UserRejectedRequestError, isUserRejection } from './errors.js'
import { type CreateConnectorFn, type EIP1193Provider, createConnector } from './types.js'

export interface InjectedTarget {
  id: string
  name: string
  icon?: string
  rdns?: string
  provider: EIP1193Provider | (() => EIP1193Provider | undefined)
}

export interface InjectedOptions {
  /** A specific wallet (EIP-6963 detail or custom). Defaults to `window.ethereum`. */
  target?: InjectedTarget | 'metaMask' | 'coinbaseWallet' | 'rabby' | 'phantom' | 'brave' | 'trust'
  /** Remember explicit disconnects so `isAuthorized` doesn't silently reconnect. */
  shimDisconnect?: boolean
}

const flags: Record<string, [string, string]> = {
  metaMask: ['isMetaMask', 'MetaMask'],
  coinbaseWallet: ['isCoinbaseWallet', 'Coinbase Wallet'],
  rabby: ['isRabby', 'Rabby'],
  phantom: ['isPhantom', 'Phantom'],
  brave: ['isBraveWallet', 'Brave Wallet'],
  trust: ['isTrust', 'Trust Wallet'],
}

function windowProvider(flag?: string): EIP1193Provider | undefined {
  if (typeof window === 'undefined') return undefined
  const eth = (window as any).ethereum as (EIP1193Provider & { providers?: EIP1193Provider[] }) | undefined
  if (!eth) return undefined
  if (!flag) return eth
  const list = eth.providers?.length ? eth.providers : [eth]
  return list.find((p) => p[flag] && !(flag === 'isMetaMask' && (p.isBraveWallet || p.isRabby || p._events?.isRabby)))
}

/** Injected EIP-1193 wallet connector (extensions, in-app browsers). */
export function injected(options: InjectedOptions = {}): CreateConnectorFn {
  const { shimDisconnect = true } = options
  const t = options.target
  const target: InjectedTarget =
    typeof t === 'object'
      ? t
      : t
        ? { id: t, name: flags[t]![1], provider: () => windowProvider(flags[t]![0]) }
        : { id: 'injected', name: 'Browser Wallet', provider: () => windowProvider() }

  return createConnector(({ chains, emitter, storage }) => {
    let bound: EIP1193Provider | undefined
    const disconnectedKey = `${target.id}.disconnected`
    const getProvider = async () => (typeof target.provider === 'function' ? target.provider() : target.provider)

    const onAccountsChanged = (accounts: string[]) => {
      if (!accounts?.length) emitter.emit('disconnect')
      else emitter.emit('change', { accounts: accounts.map((a) => getAddress(a)) })
    }
    const onChainChanged = (chainId: string | number) =>
      emitter.emit('change', { chainId: typeof chainId === 'number' ? chainId : hexToNumber(chainId as `0x${string}`) })
    const onDisconnect = (err?: { code?: number }) => {
      // MetaMask emits 1013 while it reconnects internally.
      if (err?.code === 1013) return
      emitter.emit('disconnect')
    }
    const bind = (p: EIP1193Provider) => {
      if (bound === p) return
      unbind()
      p.on?.('accountsChanged', onAccountsChanged)
      p.on?.('chainChanged', onChainChanged)
      p.on?.('disconnect', onDisconnect)
      bound = p
    }
    const unbind = () => {
      bound?.removeListener?.('accountsChanged', onAccountsChanged)
      bound?.removeListener?.('chainChanged', onChainChanged)
      bound?.removeListener?.('disconnect', onDisconnect)
      bound = undefined
    }

    const self = {
      id: target.id,
      name: target.name,
      icon: target.icon,
      rdns: target.rdns,
      type: 'injected',
      get installed() {
        return typeof target.provider === 'function' ? !!target.provider() : !!target.provider
      },
      async connect({ chainId, isReconnecting }: { chainId?: number; isReconnecting?: boolean } = {}) {
        const p = await getProvider()
        if (!p) throw new ProviderNotFoundError(target.name)
        let accounts: Address[]
        try {
          const raw: string[] = isReconnecting
            ? await p.request({ method: 'eth_accounts' })
            : await p.request({ method: 'eth_requestAccounts' })
          accounts = raw.map((a) => getAddress(a))
        } catch (e) {
          if (isUserRejection(e)) throw new UserRejectedRequestError(e)
          throw e
        }
        if (!accounts.length) throw new UserRejectedRequestError()
        bind(p)
        let current = await self.getChainId()
        if (chainId && chainId !== current) current = (await self.switchChain({ chainId })).id
        if (shimDisconnect) await storage.removeItem(disconnectedKey)
        return { accounts, chainId: current }
      },
      async disconnect() {
        const p = await getProvider()
        unbind()
        try {
          await p?.request({ method: 'wallet_revokePermissions', params: [{ eth_accounts: {} }] })
        } catch {}
        if (shimDisconnect) await storage.setItem(disconnectedKey, true)
      },
      async getAccounts() {
        const p = await getProvider()
        if (!p) throw new ProviderNotFoundError(target.name)
        const raw: string[] = await p.request({ method: 'eth_accounts' })
        return raw.map((a) => getAddress(a))
      },
      async getChainId() {
        const p = await getProvider()
        if (!p) throw new ProviderNotFoundError(target.name)
        const id = await p.request({ method: 'eth_chainId' })
        return typeof id === 'number' ? id : hexToNumber(id)
      },
      getProvider,
      async isAuthorized() {
        if (shimDisconnect && (await storage.getItem(disconnectedKey))) return false
        const p = await getProvider()
        if (!p) return false
        try {
          const accounts = await self.getAccounts()
          if (accounts.length) bind(p)
          return accounts.length > 0
        } catch {
          return false
        }
      },
      async switchChain({ chainId }: { chainId: number }) {
        const chain = chains.find((c) => c.id === chainId)
        if (!chain) throw new ChainNotConfiguredError(chainId)
        const p = await getProvider()
        if (!p) throw new ProviderNotFoundError(target.name)
        const hexId = numberToHex(chainId)
        try {
          await p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hexId }] })
        } catch (e) {
          const err = e as { code?: number; data?: { originalError?: { code?: number } } }
          if (isUserRejection(e)) throw new UserRejectedRequestError(e)
          if (err.code === 4902 || err.data?.originalError?.code === 4902 || err.code === -32603) {
            try {
              await p.request({ method: 'wallet_addEthereumChain', params: [toAddEthereumChainParameter(chain)] })
              await p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hexId }] })
            } catch (e2) {
              if (isUserRejection(e2)) throw new UserRejectedRequestError(e2)
              throw new SwitchChainError(e2)
            }
          } else throw new SwitchChainError(e)
        }
        emitter.emit('change', { chainId })
        return chain
      },
    }
    return self
  })
}
