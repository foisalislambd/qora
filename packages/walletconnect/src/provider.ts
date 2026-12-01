import { EIP155_EVENTS, EIP155_METHODS, getAccountsFromNamespaces, parseAccountId, type ProposalNamespaces } from './caip.js'
import { SignClient, type SignClientOptions } from './client.js'
import type { Session } from './types.js'

type Listener = (...args: any[]) => void

export interface EthereumProviderOptions extends Omit<SignClientOptions, 'metadata'> {
  metadata: SignClientOptions['metadata']
  /** Chains the wallet MUST support (keep empty for best wallet compatibility; use optionalChains). */
  chains?: number[]
  optionalChains: number[]
  methods?: string[]
  events?: string[]
  /** Map of chainId → RPC URL, used for read-only methods (eth_call, eth_getBalance…). */
  rpcMap?: Record<number, string>
}

const WALLET_METHODS = new Set([...EIP155_METHODS.filter((m) => !['eth_accounts', 'eth_requestAccounts', 'eth_chainId'].includes(m))])

/**
 * EIP-1193 provider backed by our SignClient — lets the rest of qora treat a
 * WalletConnect session exactly like an injected wallet.
 */
export class EthereumProvider {
  client!: SignClient
  session?: Session
  chainId: number
  accounts: string[] = []
  private opts: EthereumProviderOptions
  private listeners = new Map<string, Set<Listener>>()

  private constructor(opts: EthereumProviderOptions) {
    this.opts = opts
    this.chainId = opts.chains?.[0] ?? opts.optionalChains[0]!
  }

  static async init(opts: EthereumProviderOptions): Promise<EthereumProvider> {
    const p = new EthereumProvider(opts)
    p.client = await SignClient.init(opts)
    p.restore()
    p.bindClient()
    return p
  }

  on(event: string, fn: Listener) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set())
    this.listeners.get(event)!.add(fn)
    return this
  }
  removeListener(event: string, fn: Listener) {
    this.listeners.get(event)?.delete(fn)
    return this
  }
  private emit(event: string, ...args: unknown[]) {
    this.listeners.get(event)?.forEach((fn) => fn(...args))
  }

  private restore() {
    const s = this.client.getActiveSessions().find((x) => x.self.metadata.url === this.opts.metadata.url) ?? this.client.getActiveSessions()[0]
    if (s) this.setSession(s)
  }

  private setSession(s: Session) {
    this.session = s
    const accounts = getAccountsFromNamespaces(s.namespaces, ['eip155'])
    const onChain = accounts.filter((a) => parseAccountId(a).reference === String(this.chainId))
    if (!onChain.length && accounts.length) this.chainId = Number(parseAccountId(accounts[0]!).reference)
    this.accounts = [...new Set((onChain.length ? onChain : accounts).map((a) => parseAccountId(a).address))]
  }

  private bindClient() {
    this.client.on('session_event', ({ topic, params }) => {
      if (topic !== this.session?.topic) return
      const { name, data } = params.event
      if (name === 'chainChanged') {
        this.chainId = Number(typeof data === 'string' && data.startsWith('0x') ? parseInt(data, 16) : String(data).replace(/^eip155:/, ''))
        this.emit('chainChanged', '0x' + this.chainId.toString(16))
      } else if (name === 'accountsChanged') {
        this.accounts = (data as string[]).map((a) => (a.includes(':') ? parseAccountId(a).address : a))
        this.emit('accountsChanged', this.accounts)
      } else this.emit(name, data)
    })
    this.client.on('session_update', ({ topic }) => {
      if (topic !== this.session?.topic) return
      this.setSession(this.client.sessions.get(topic)!)
      this.emit('accountsChanged', this.accounts)
    })
    const gone = ({ topic }: { topic: string }) => {
      if (topic !== this.session?.topic) return
      this.session = undefined
      this.accounts = []
      this.emit('disconnect', { code: 6000, message: 'Session ended' })
    }
    this.client.on('session_delete', gone)
    this.client.on('session_expire', gone)
  }

  private namespaces(): { required: ProposalNamespaces; optional: ProposalNamespaces } {
    const methods = this.opts.methods ?? EIP155_METHODS
    const events = this.opts.events ?? EIP155_EVENTS
    const required: ProposalNamespaces = this.opts.chains?.length
      ? { eip155: { chains: this.opts.chains.map((c) => `eip155:${c}`), methods: ['eth_sendTransaction', 'personal_sign'], events } }
      : {}
    const optional: ProposalNamespaces = { eip155: { chains: this.opts.optionalChains.map((c) => `eip155:${c}`), methods, events } }
    return { required, optional }
  }

  /** Start a new pairing; emits `display_uri` with the `wc:` URI to render. */
  async connect(opts: { pairingTopic?: string } = {}): Promise<Session> {
    const { required, optional } = this.namespaces()
    const { uri, approval } = await this.client.connect({ requiredNamespaces: required, optionalNamespaces: optional, pairingTopic: opts.pairingTopic })
    if (uri) this.emit('display_uri', uri)
    const session = await approval()
    this.setSession(session)
    this.emit('connect', { chainId: '0x' + this.chainId.toString(16) })
    this.emit('accountsChanged', this.accounts)
    return session
  }

  async disconnect() {
    if (this.session) await this.client.disconnect({ topic: this.session.topic }).catch(() => {})
    this.session = undefined
    this.accounts = []
    this.emit('disconnect', { code: 6000, message: 'User disconnected' })
  }

  async request<T = any>({ method, params }: { method: string; params?: unknown }): Promise<T> {
    switch (method) {
      case 'eth_requestAccounts':
        if (!this.session) await this.connect()
        return this.accounts as T
      case 'eth_accounts':
        return this.accounts as T
      case 'eth_chainId':
        return ('0x' + this.chainId.toString(16)) as T
      case 'wallet_switchEthereumChain': {
        const id = parseInt((params as [{ chainId: string }])[0].chainId, 16)
        const ns = this.session?.namespaces.eip155
        const approved = ns?.accounts.some((a) => parseAccountId(a).reference === String(id)) || ns?.chains?.includes(`eip155:${id}`)
        if (approved) {
          // Inform the wallet when it supports switching; ignore failure (session already covers the chain).
          if (ns?.methods.includes(method)) await this.walletRequest(method, params).catch(() => {})
          this.chainId = id
          this.emit('chainChanged', '0x' + id.toString(16))
          return null as T
        }
        const res = await this.walletRequest<T>(method, params)
        this.chainId = id
        this.emit('chainChanged', '0x' + id.toString(16))
        return res
      }
    }
    if (WALLET_METHODS.has(method) || method.startsWith('wallet_') || method.startsWith('eth_sign') || method === 'personal_sign')
      return this.walletRequest<T>(method, params)
    return this.rpcRequest<T>(method, params)
  }

  private walletRequest<T>(method: string, params: unknown): Promise<T> {
    if (!this.session) throw Object.assign(new Error('WalletConnect session not established'), { code: 4100 })
    return this.client.request<T>({ topic: this.session.topic, chainId: `eip155:${this.chainId}`, request: { method, params } })
  }

  private async rpcRequest<T>(method: string, params: unknown): Promise<T> {
    const url = this.opts.rpcMap?.[this.chainId]
    if (!url) return this.walletRequest<T>(method, params)
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params: params ?? [] }),
    })
    const json = await res.json()
    if (json.error) throw Object.assign(new Error(json.error.message), { code: json.error.code, data: json.error.data })
    return json.result
  }
}
