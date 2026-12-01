import { type Config, type Connector, connect, getAccount, QoraError, isUserRejection } from '@qora/core'
import { type WalletEntry, wallets as bundled, loadRegistry, walletImageUrl } from '@qora/registry'

export type View = 'wallets' | 'qr' | 'connecting' | 'error' | 'account' | 'chains' | 'get-wallet'

export interface WalletOption {
  id: string
  name: string
  icon?: string
  color?: string
  installed: boolean
  recent: boolean
  /** The connector used to connect (injected/6963 or WalletConnect). */
  connector?: Connector
  entry?: WalletEntry
  kind: 'injected' | 'walletConnect' | 'connector'
}

export interface ControllerState {
  open: boolean
  view: View
  uri?: string
  wallet?: WalletOption
  error?: string
  rejected?: boolean
}

export interface ControllerOptions {
  /** Registry JSON URL to merge over the bundled list. */
  registryUrl?: string
  /** Wallet ids to pin to the top. */
  featuredWalletIds?: string[]
  /** Wallet ids to hide. */
  excludeWalletIds?: string[]
  /**
   * Official wallet logos are loaded from the WalletConnect explorer CDN using this projectId
   * (defaults to the WalletConnect connector's projectId). `false` disables remote logos (monograms only).
   */
  walletImages?: false | { projectId?: string; size?: 'sm' | 'md' | 'lg' }
}

export const isMobile = (): boolean => typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Opera Mini|IEMobile|Mobile/i.test(navigator.userAgent)

/**
 * Headless connect controller: all modal logic (wallet list, ordering, QR/deep-link
 * flow, errors) without any DOM. Build your own UI on top, or use <qora-modal>.
 */
export function createController(config: Config, opts: ControllerOptions = {}) {
  let state: ControllerState = { open: false, view: 'wallets' }
  let registry: WalletEntry[] = [...bundled]
  let recentId: string | null = null
  const listeners = new Set<(s: ControllerState) => void>()
  const set = (p: Partial<ControllerState>) => {
    state = { ...state, ...p }
    listeners.forEach((l) => l(state))
  }
  void config.storage.getItem<string>('recentConnectorId').then((id) => (recentId = id))
  if (opts.registryUrl) void loadRegistry(opts.registryUrl).then((w) => ((registry = w), set({})))
  config._internal.connectorsChanged.on('change', () => set({}))

  const wcConnector = () => config.connectors.find((c) => c.type === 'walletConnect')

  const img = (w?: WalletEntry) => {
    if (!w || opts.walletImages === false) return w?.icon
    const projectId = opts.walletImages?.projectId ?? (wcConnector() as { projectId?: string } | undefined)?.projectId
    return walletImageUrl(w, { projectId, size: opts.walletImages?.size })
  }

  function getWalletOptions(): WalletOption[] {
    const out: WalletOption[] = []
    const seen = new Set<string>()
    for (const c of config.connectors) {
      if (c.type === 'walletConnect') continue
      const rdns = Array.isArray(c.rdns) ? c.rdns[0] : c.rdns
      const entry = registry.find((w) => (rdns && w.rdns === rdns) || w.id === c.id)
      const installed = c.installed ?? c.type === 'injected'
      // Hide the generic "Browser Wallet" when EIP-6963 found a specific one.
      if (c.id === 'injected' && config.connectors.some((x) => x.type === 'injected' && x.id !== 'injected' && x.installed)) continue
      // Hide connectors that can't work here (extension missing, Safe outside its iframe…).
      if (c.ready === false || (c.type === 'injected' && !installed)) continue
      if (entry) seen.add(entry.id)
      out.push({
        id: c.id,
        name: c.name,
        icon: c.icon ?? img(entry),
        color: entry?.color,
        installed: !!installed,
        recent: c.id === recentId,
        connector: c,
        entry,
        kind: c.type === 'injected' ? 'injected' : 'connector',
      })
    }
    const wc = wcConnector()
    if (wc) {
      for (const w of registry) {
        if (seen.has(w.id) || (!w.mobile?.native && !w.mobile?.universal)) continue
        out.push({ id: w.id, name: w.name, icon: img(w), color: w.color, installed: false, recent: false, connector: wc, entry: w, kind: 'walletConnect' })
      }
      out.push({
        id: 'walletConnect',
        name: 'WalletConnect',
        icon: wc.icon,
        color: '#3396ff',
        installed: false,
        recent: recentId === 'walletConnect',
        connector: wc,
        kind: 'walletConnect',
      })
    }
    const featured = opts.featuredWalletIds ?? []
    const rank = (w: WalletOption) => (w.recent ? 0 : w.installed ? 1 : featured.includes(w.id) ? 2 : 3)
    return out
      .filter((w) => !opts.excludeWalletIds?.includes(w.id))
      .sort((a, b) => rank(a) - rank(b) || (featured.indexOf(a.id) + 1 || 99) - (featured.indexOf(b.id) + 1 || 99))
  }

  async function connectWallet(w: WalletOption) {
    if (!w.connector) return set({ view: 'get-wallet', wallet: w })
    set({ view: w.kind === 'walletConnect' ? 'qr' : 'connecting', wallet: w, uri: undefined, error: undefined, rejected: false })
    const off = w.connector.emitter.on('message', ({ type, data }) => {
      if (type !== 'display_uri') return
      const uri = data as string
      set({ uri })
      // On mobile, jump straight into the chosen wallet app.
      const link = w.entry?.mobile && deepLink(w.entry, uri)
      if (isMobile() && link) window.location.href = link
    })
    try {
      await connect(config, { connector: w.connector })
      set({ view: 'account', open: false })
    } catch (e) {
      const rejected = isUserRejection(e) || (e as QoraError)?.code === 4001
      set({ view: 'error', error: (e as Error).message, rejected })
    } finally {
      off()
    }
  }

  return {
    getState: () => state,
    subscribe(fn: (s: ControllerState) => void) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    open(view?: View) {
      set({ open: true, view: view ?? (getAccount(config).isConnected ? 'account' : 'wallets'), error: undefined })
    },
    close: () => set({ open: false }),
    setView: (view: View) => set({ view }),
    getWalletOptions,
    connectWallet,
    retry: () => state.wallet && connectWallet(state.wallet),
    get registry() {
      return registry
    },
  }
}
export type Controller = ReturnType<typeof createController>

export function deepLink(entry: WalletEntry, uri: string): string | undefined {
  const enc = encodeURIComponent(uri)
  const m = entry.mobile
  if (!m) return undefined
  if (m.universal) return `${m.universal.replace(/\/+$/, '')}/wc?uri=${enc}`
  if (m.native) {
    const n = /:\/\/.+/.test(m.native) ? m.native.replace(/\/*$/, '/') : `${m.native.replace(/[:/]+$/, '')}://`
    return `${n}wc?uri=${enc}`
  }
  return undefined
}
