import {
  type Config,
  type Connector,
  type GetAccountReturnType,
  connect,
  disconnect,
  getAccount,
  getBalance,
  signMessage,
  switchChain,
  watchAccount,
  watchChainId,
  type GetBalanceReturnType,
} from '@qora/core'
import type { Address } from '@qora/utils'

/** Svelte store contract (works in Svelte 3/4 and Svelte 5 with `$store`). No runtime import of svelte needed. */
export interface Readable<T> {
  subscribe(run: (value: T) => void): () => void
}

export function readable<T>(initial: T, start: (set: (v: T) => void) => () => void): Readable<T> {
  let value = initial
  const subs = new Set<(v: T) => void>()
  let stop: (() => void) | undefined
  const set = (v: T) => {
    value = v
    subs.forEach((s) => s(v))
  }
  return {
    subscribe(run) {
      if (!subs.size) stop = start(set)
      subs.add(run)
      run(value)
      return () => {
        subs.delete(run)
        if (!subs.size) {
          stop?.()
          stop = undefined
        }
      }
    },
  }
}

export const account = (config: Config): Readable<GetAccountReturnType> =>
  readable(getAccount(config), (set) => {
    set(getAccount(config))
    return watchAccount(config, { onChange: set })
  })

export const chainId = (config: Config): Readable<number> => readable(config.getState().chainId, (set) => watchChainId(config, { onChange: set }))

/** Native balance of the connected (or given) address; refreshes on account/chain change and every `interval` ms. */
export const balance = (config: Config, opts: { address?: Address; interval?: number } = {}): Readable<GetBalanceReturnType | undefined> =>
  readable<GetBalanceReturnType | undefined>(undefined, (set) => {
    const load = () => {
      const a = getAccount(config)
      const address = opts.address ?? a.address
      if (!address) return set(undefined)
      getBalance(config, { address, chainId: a.chainId }).then(set, () => {})
    }
    load()
    const off = watchAccount(config, { onChange: load })
    const t = opts.interval ? setInterval(load, opts.interval) : undefined
    return () => {
      off()
      if (t) clearInterval(t)
    }
  })

/** Convenience bundle: `const q = createQoraStores(config); $q.account`. */
export function createQoraStores(config: Config) {
  return {
    account: account(config),
    chainId: chainId(config),
    balance: balance(config),
    connect: (connector: Connector, chainId?: number) => connect(config, { connector, chainId }),
    disconnect: () => disconnect(config),
    switchChain: (chainId: number) => switchChain(config, { chainId }),
    signMessage: (message: string) => signMessage(config, { message }),
    connectors: config.connectors,
  }
}
