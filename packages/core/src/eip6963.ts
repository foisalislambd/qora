import type { EIP1193Provider } from './types.js'

export interface EIP6963ProviderInfo {
  uuid: string
  name: string
  icon: string
  rdns: string
}
export interface EIP6963ProviderDetail {
  info: EIP6963ProviderInfo
  provider: EIP1193Provider
}

/**
 * EIP-6963 multi-injected provider discovery. Listens for `eip6963:announceProvider`
 * and dispatches `eip6963:requestProvider`. Returns an unsubscribe function.
 */
export function createProviderStore() {
  const providers = new Map<string, EIP6963ProviderDetail>()
  const listeners = new Set<(all: EIP6963ProviderDetail[], added?: EIP6963ProviderDetail) => void>()
  let started = false
  const onAnnounce = (event: Event) => {
    const detail = (event as CustomEvent<EIP6963ProviderDetail>).detail
    if (!detail?.info?.rdns || !detail.provider) return
    if ([...providers.values()].some((p) => p.provider === detail.provider)) return
    providers.set(detail.info.rdns, detail)
    const all = [...providers.values()]
    listeners.forEach((l) => l(all, detail))
  }
  const start = () => {
    if (started || typeof window === 'undefined') return
    started = true
    window.addEventListener('eip6963:announceProvider', onAnnounce)
    window.dispatchEvent(new Event('eip6963:requestProvider'))
  }
  return {
    getProviders: () => (start(), [...providers.values()]),
    findProvider: (rdns: string) => (start(), providers.get(rdns)),
    subscribe(fn: (all: EIP6963ProviderDetail[], added?: EIP6963ProviderDetail) => void, opts: { emitImmediately?: boolean } = {}) {
      listeners.add(fn)
      start()
      if (opts.emitImmediately) fn([...providers.values()])
      return () => listeners.delete(fn)
    },
    reset() {
      providers.clear()
      window.dispatchEvent(new Event('eip6963:requestProvider'))
    },
    destroy() {
      listeners.clear()
      providers.clear()
      if (started) window.removeEventListener('eip6963:announceProvider', onAnnounce)
      started = false
    },
  }
}
export type ProviderStore = ReturnType<typeof createProviderStore>
