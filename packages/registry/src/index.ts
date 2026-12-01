import data from '../wallets.json'

export interface WalletEntry {
  id: string
  name: string
  /** EIP-6963 reverse-DNS id, used to match installed extensions. */
  rdns?: string
  /** Icon URL or data URI. When absent, UIs render a monogram using `color`. */
  icon?: string
  color?: string
  homepage?: string
  /** WalletConnect deep links for mobile. */
  mobile?: { native?: string; universal?: string }
  desktop?: { native?: string; universal?: string }
  downloads?: { chrome?: string; firefox?: string; ios?: string; android?: string }
  chains?: string[]
  /** WalletConnect Cloud explorer listing id (public). */
  explorerId?: string
  /** WalletConnect explorer image id — the logo is loaded remotely (see `walletImageUrl`), never bundled. */
  imageId?: string
}

export interface Registry {
  version: number
  wallets: WalletEntry[]
}

/** Bundled registry (also published as `@qora/registry/wallets.json`). */
export const registry: Registry = data as Registry
export const wallets: readonly WalletEntry[] = registry.wallets

function isEntry(w: unknown): w is WalletEntry {
  const x = w as WalletEntry
  return !!x && typeof x.id === 'string' && typeof x.name === 'string'
}

/**
 * Load a registry JSON from a URL (your CDN / API) and merge it over the bundled one,
 * so new wallets can be added without a library release. Falls back to bundled data on error.
 */
export async function loadRegistry(url: string, opts: { fetch?: typeof fetch; merge?: boolean; timeout?: number } = {}): Promise<WalletEntry[]> {
  const f = opts.fetch ?? globalThis.fetch
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), opts.timeout ?? 5000)
  try {
    const res = await f(url, { signal: ctrl.signal })
    const json = (await res.json()) as Registry | WalletEntry[]
    const remote = (Array.isArray(json) ? json : json.wallets).filter(isEntry)
    if (opts.merge === false) return remote
    return mergeWallets(wallets, remote)
  } catch {
    return [...wallets]
  } finally {
    clearTimeout(t)
  }
}

export function mergeWallets(base: readonly WalletEntry[], extra: readonly WalletEntry[]): WalletEntry[] {
  const map = new Map(base.map((w) => [w.id, w]))
  for (const w of extra) map.set(w.id, { ...map.get(w.id), ...w })
  return [...map.values()]
}

export const findWallet = (idOrRdns: string, list: readonly WalletEntry[] = wallets): WalletEntry | undefined =>
  list.find((w) => w.id === idOrRdns || w.rdns === idOrRdns)

export const walletsForChain = (namespace: string, list: readonly WalletEntry[] = wallets) => list.filter((w) => !w.chains || w.chains.includes(namespace))

export const EXPLORER_API = 'https://explorer-api.walletconnect.com'

/**
 * Official wallet logo URL, served by the WalletConnect explorer CDN. Logos are trademarks of their owners
 * and are hot-linked rather than redistributed with this package. Needs a WalletConnect/Reown projectId.
 * Explicit `icon` (data URI / https) on an entry takes precedence.
 */
export function walletImageUrl(
  w: Pick<WalletEntry, 'icon' | 'imageId'>,
  opts: { projectId?: string; size?: 'sm' | 'md' | 'lg'; explorerUrl?: string } = {},
): string | undefined {
  if (w.icon) return w.icon
  if (!w.imageId || !opts.projectId) return undefined
  return `${opts.explorerUrl ?? EXPLORER_API}/v3/logo/${opts.size ?? 'md'}/${encodeURIComponent(w.imageId)}?projectId=${encodeURIComponent(opts.projectId)}`
}
