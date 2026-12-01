import { getWallets, isSolanaWallet, type SolanaChain, type Wallet, type WalletAccount } from './standard.js'
import { toBase58 } from './base58.js'

export type SolanaStatus = 'disconnected' | 'connecting' | 'connected'
export interface SolanaState {
  wallets: readonly Wallet[]
  wallet: Wallet | null
  account: WalletAccount | null
  status: SolanaStatus
  chain: SolanaChain
}

export interface SolanaConfigOptions {
  chain?: SolanaChain
  rpcUrl?: string
  /** Restore the last wallet silently on load (default true). */
  autoConnect?: boolean
  storageKey?: string
}

const RPC: Record<SolanaChain, string> = {
  'solana:mainnet': 'https://api.mainnet-beta.solana.com',
  'solana:devnet': 'https://api.devnet.solana.com',
  'solana:testnet': 'https://api.testnet.solana.com',
  'solana:localnet': 'http://127.0.0.1:8899',
}

/** Framework-agnostic Solana wallet store over the Wallet Standard. */
export function createSolanaConfig(opts: SolanaConfigOptions = {}) {
  const key = opts.storageKey ?? 'qora.solana.wallet'
  const reg = getWallets()
  let state: SolanaState = {
    wallets: reg.get().filter(isSolanaWallet),
    wallet: null,
    account: null,
    status: 'disconnected',
    chain: opts.chain ?? 'solana:mainnet',
  }
  const listeners = new Set<(s: SolanaState) => void>()
  const set = (p: Partial<SolanaState>) => {
    state = { ...state, ...p }
    listeners.forEach((l) => l(state))
  }
  let offEvents: (() => void) | undefined
  const ls = () => (typeof localStorage !== 'undefined' ? localStorage : undefined)

  reg.on((all) => {
    set({ wallets: all.filter(isSolanaWallet) })
    void tryAuto()
  })

  async function tryAuto() {
    if (opts.autoConnect === false || state.status !== 'disconnected') return
    const name = ls()?.getItem(key)
    const w = name && state.wallets.find((x) => x.name === name)
    if (w) await connect(w, { silent: true }).catch(() => {})
  }

  function feature<T = any>(name: string): T {
    const f = state.wallet?.features[name]
    if (!f) throw new Error(`${state.wallet?.name ?? 'Wallet'} does not support ${name}`)
    return f as T
  }

  async function connect(wallet: Wallet | string, o: { silent?: boolean } = {}) {
    const w = typeof wallet === 'string' ? state.wallets.find((x) => x.name === wallet) : wallet
    if (!w) throw new Error(`Wallet ${wallet} not found`)
    set({ status: 'connecting', wallet: w })
    try {
      const { accounts } = await w.features['standard:connect'].connect({ silent: o.silent })
      const list: readonly WalletAccount[] = accounts?.length ? accounts : w.accounts
      const account = list.find((a) => a.chains.includes(state.chain)) ?? list[0] ?? null
      if (!account) throw new Error('No accounts')
      offEvents?.()
      offEvents = w.features['standard:events']?.on('change', (p: { accounts?: readonly WalletAccount[] }) => {
        if (!p.accounts) return
        if (!p.accounts.length) return void disconnect()
        set({ account: p.accounts.find((a) => a.address === state.account?.address) ?? p.accounts[0]! })
      })
      ls()?.setItem(key, w.name)
      set({ status: 'connected', account })
      return account
    } catch (e) {
      set({ status: 'disconnected', wallet: null, account: null })
      throw e
    }
  }

  async function disconnect() {
    const w = state.wallet
    offEvents?.()
    offEvents = undefined
    ls()?.removeItem(key)
    set({ status: 'disconnected', wallet: null, account: null })
    await w?.features['standard:disconnect']?.disconnect().catch(() => {})
  }

  const requireAccount = () => {
    if (!state.account) throw new Error('Not connected')
    return state.account
  }

  async function signMessage(message: string | Uint8Array): Promise<{ signature: Uint8Array; signatureBase58: string }> {
    const account = requireAccount()
    const bytes = typeof message === 'string' ? new TextEncoder().encode(message) : message
    const [out] = await feature('solana:signMessage').signMessage({ account, message: bytes })
    return { signature: out.signature, signatureBase58: toBase58(out.signature) }
  }

  /** Sign a serialized (wire-format) transaction. */
  async function signTransaction(transaction: Uint8Array): Promise<Uint8Array> {
    const account = requireAccount()
    const [out] = await feature('solana:signTransaction').signTransaction({ account, transaction, chain: state.chain })
    return out.signedTransaction
  }

  /** Sign & send a serialized transaction; returns the base58 signature. */
  async function signAndSendTransaction(transaction: Uint8Array, o: { commitment?: 'processed' | 'confirmed' | 'finalized' } = {}): Promise<string> {
    const account = requireAccount()
    const [out] = await feature('solana:signAndSendTransaction').signAndSendTransaction({ account, transaction, chain: state.chain, options: o })
    return toBase58(out.signature)
  }

  async function rpc<T>(method: string, params: unknown[]): Promise<T> {
    const res = await fetch(opts.rpcUrl ?? RPC[state.chain], {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })
    const j = await res.json()
    if (j.error) throw new Error(j.error.message)
    return j.result
  }

  /** Balance in lamports (1 SOL = 1e9 lamports). */
  const getBalance = async (address = requireAccount().address) => BigInt((await rpc<{ value: number }>('getBalance', [address])).value)

  void tryAuto()

  return {
    getState: () => state,
    subscribe(fn: (s: SolanaState) => void) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    connect,
    disconnect,
    signMessage,
    signTransaction,
    signAndSendTransaction,
    getBalance,
    rpc,
    setChain: (chain: SolanaChain) => set({ chain }),
  }
}
export type SolanaConfig = ReturnType<typeof createSolanaConfig>
