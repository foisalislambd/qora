/** Minimal Wallet Standard types (github.com/wallet-standard) — implemented in-house, no deps. */
export type IdentifierString = `${string}:${string}`
export interface WalletAccount {
  readonly address: string
  readonly publicKey: Uint8Array
  readonly chains: readonly IdentifierString[]
  readonly features: readonly IdentifierString[]
  readonly label?: string
  readonly icon?: string
}
export interface Wallet {
  readonly version: '1.0.0'
  readonly name: string
  readonly icon: `data:image/${string};base64,${string}`
  readonly chains: readonly IdentifierString[]
  readonly features: Readonly<Record<string, any>>
  readonly accounts: readonly WalletAccount[]
}
export interface WalletsApi {
  register(...wallets: Wallet[]): () => void
}
type RegisterCallback = (api: WalletsApi) => void

export const SOLANA_CHAINS = ['solana:mainnet', 'solana:devnet', 'solana:testnet', 'solana:localnet'] as const
export type SolanaChain = (typeof SOLANA_CHAINS)[number]

let registry: ReturnType<typeof createRegistry> | undefined

function createRegistry() {
  const wallets = new Set<Wallet>()
  const listeners = new Set<(w: readonly Wallet[]) => void>()
  const notify = () => listeners.forEach((l) => l([...wallets]))
  const api: WalletsApi = {
    register(...ws) {
      ws.forEach((w) => wallets.add(w))
      notify()
      return () => {
        ws.forEach((w) => wallets.delete(w))
        notify()
      }
    },
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('wallet-standard:register-wallet', (e) => {
      const cb = (e as CustomEvent<RegisterCallback>).detail
      try {
        cb(api)
      } catch {}
    })
    // Tell wallets that loaded before us to register.
    const ev = new Event('wallet-standard:app-ready') as Event & { detail: WalletsApi }
    Object.defineProperty(ev, 'detail', { value: api })
    window.dispatchEvent(ev)
  }
  return {
    get: () => [...wallets],
    on(fn: (w: readonly Wallet[]) => void) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    register: api.register,
  }
}

/** The app side of the Wallet Standard registry (singleton per page). */
export function getWallets() {
  registry ??= createRegistry()
  return registry
}

/** Wallets that can be used on Solana (support a solana chain + standard:connect). */
export const isSolanaWallet = (w: Wallet): boolean =>
  w.chains.some((c) => c.startsWith('solana:')) && 'standard:connect' in w.features
