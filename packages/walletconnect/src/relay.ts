import { type JsonRpcPayload, formatRequest, formatResult, isError, isRequest, isResponse, WalletConnectError } from './jsonrpc.js'
import { type Ed25519KeyPair, signRelayJwt } from './jwt.js'

export const DEFAULT_RELAY_URL = 'wss://relay.walletconnect.org'

export interface RelayMessage {
  topic: string
  message: string
  publishedAt: number
  tag?: number
  attestation?: string
}

export interface PublishOptions {
  ttl?: number
  tag?: number
  prompt?: boolean
  /** Verify API JWT attestation forwarded to subscribers. */
  attestation?: string
}

type WSLike = {
  readyState: number
  send(data: string): void
  close(code?: number, reason?: string): void
  onopen: ((ev: any) => void) | null
  onclose: ((ev: any) => void) | null
  onerror: ((ev: any) => void) | null
  onmessage: ((ev: { data: any }) => void) | null
}
export type WebSocketFactory = (url: string) => WSLike

export interface RelayClientOptions {
  relayUrl?: string
  projectId?: string
  keyPair: Ed25519KeyPair
  /** User agent string sent as `ua` query param. */
  userAgent?: string
  /** Custom WebSocket constructor (Node < 22, React Native, tests). */
  webSocket?: WebSocketFactory
  /** Request timeout in ms. */
  timeout?: number
  /** Max reconnect delay (ms). */
  maxBackoff?: number
  /** Extra query params (e.g. `origin`, `packageName`, `bundleId`). */
  query?: Record<string, string>
}

type Pending = { resolve: (v: any) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout>; method: string }

/**
 * WalletConnect IRN relay client: JSON-RPC over WebSocket with did:key JWT auth,
 * `irn_publish` / `irn_subscribe` / `irn_unsubscribe`, subscription acks,
 * automatic reconnect with exponential backoff, offline queue and re-subscription.
 */
export class RelayClient {
  readonly relayUrl: string
  private opts: RelayClientOptions
  private ws?: WSLike
  private pending = new Map<number, Pending>()
  private queue: string[] = []
  private subs = new Map<string, string>() // topic -> subscription id
  private handlers = new Set<(m: RelayMessage) => void>()
  private stateHandlers = new Set<(s: 'open' | 'closed') => void>()
  private attempts = 0
  private closedByUser = false
  private connecting?: Promise<void>
  private seen = new Set<string>()

  constructor(opts: RelayClientOptions) {
    this.opts = opts
    this.relayUrl = opts.relayUrl ?? DEFAULT_RELAY_URL
  }

  get connected(): boolean {
    return this.ws?.readyState === 1
  }

  onMessage(fn: (m: RelayMessage) => void): () => void {
    this.handlers.add(fn)
    return () => this.handlers.delete(fn)
  }
  onStateChange(fn: (s: 'open' | 'closed') => void): () => void {
    this.stateHandlers.add(fn)
    return () => this.stateHandlers.delete(fn)
  }

  /** Full connection URL with auth JWT. */
  buildUrl(): string {
    const auth = signRelayJwt({ keyPair: this.opts.keyPair, aud: this.relayUrl })
    const q = new URLSearchParams({
      auth,
      ...(this.opts.projectId ? { projectId: this.opts.projectId } : {}),
      ua: this.opts.userAgent ?? 'wc-2/qora-0.1.0',
      useOnCloseEvent: 'true',
      ...this.opts.query,
    })
    return `${this.relayUrl}${this.relayUrl.includes('?') ? '&' : '?'}${q.toString()}`
  }

  connect(): Promise<void> {
    if (this.connected) return Promise.resolve()
    if (this.connecting) return this.connecting
    this.closedByUser = false
    this.connecting = new Promise<void>((resolve, reject) => {
      const factory: WebSocketFactory = this.opts.webSocket ?? ((url) => new (globalThis as any).WebSocket(url))
      let ws: WSLike
      try {
        ws = factory(this.buildUrl())
      } catch (e) {
        this.connecting = undefined
        return reject(e)
      }
      this.ws = ws
      ws.onopen = () => {
        this.attempts = 0
        this.connecting = undefined
        resolve()
        this.stateHandlers.forEach((h) => h('open'))
        void this.onOpen()
      }
      ws.onerror = () => {}
      ws.onclose = (ev: { code?: number; reason?: string }) => {
        const wasConnecting = !!this.connecting
        this.connecting = undefined
        this.ws = undefined
        this.stateHandlers.forEach((h) => h('closed'))
        if (wasConnecting && this.attempts === 0 && ev?.code && ev.code >= 4000)
          reject(new WalletConnectError(ev.code, `Relay rejected connection: ${ev.reason || ev.code}`))
        if (!this.closedByUser) this.scheduleReconnect()
        else if (wasConnecting) reject(new Error('Relay connection closed'))
      }
      ws.onmessage = (ev) => this.onRaw(typeof ev.data === 'string' ? ev.data : String(ev.data))
    })
    return this.connecting
  }

  private scheduleReconnect() {
    const delay = Math.min(this.opts.maxBackoff ?? 30_000, 500 * 2 ** this.attempts++)
    setTimeout(() => {
      if (!this.closedByUser) this.connect().catch(() => {})
    }, delay)
  }

  private async onOpen() {
    // Re-subscribe known topics (fresh subscription ids, batched), then flush queued frames.
    const topics = [...this.subs.entries()].filter(([, id]) => id !== '').map(([t]) => t)
    if (topics.length) {
      for (const t of topics) this.subs.delete(t)
      await this.batchSubscribe(topics).catch(() => topics.forEach((t) => this.subs.set(t, 'retry')))
    }
    const q = this.queue
    this.queue = []
    q.forEach((f) => this.ws?.send(f))
  }

  async disconnect(opts: { drainMs?: number } = {}): Promise<void> {
    // Let in-flight publishes get their acks (avoids losing a just-sent response on shutdown).
    const until = Date.now() + (opts.drainMs ?? 1000)
    while (this.connected && [...this.pending.values()].some((p) => p.method === 'irn_publish') && Date.now() < until)
      await new Promise((r) => setTimeout(r, 10))
    this.closedByUser = true
    this.ws?.close(1000, 'client disconnect')
    this.ws = undefined
    for (const [, p] of this.pending) {
      clearTimeout(p.timer)
      p.reject(new Error(`Relay disconnected (${p.method})`))
    }
    this.pending.clear()
  }

  private send(frame: string) {
    if (this.connected) this.ws!.send(frame)
    else {
      this.queue.push(frame)
      if (!this.connecting && !this.closedByUser) this.connect().catch(() => {})
    }
  }

  private rpc<T>(method: string, params: unknown): Promise<T> {
    const req = formatRequest(method, params)
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(req.id)
        reject(new Error(`Relay ${method} timed out`))
      }, this.opts.timeout ?? 15_000)
      this.pending.set(req.id, { resolve, reject, timer, method })
      this.send(JSON.stringify(req))
    })
  }

  private onRaw(raw: string) {
    let payload: JsonRpcPayload
    try {
      payload = JSON.parse(raw)
    } catch {
      return
    }
    if (isResponse(payload)) {
      const p = this.pending.get(payload.id)
      if (!p) return
      clearTimeout(p.timer)
      this.pending.delete(payload.id)
      if (isError(payload)) p.reject(new WalletConnectError(payload.error.code, payload.error.message, payload.error.data))
      else p.resolve(payload.result)
      return
    }
    if (isRequest(payload) && payload.method.endsWith('_subscription')) {
      const params = payload.params as { id: string; data: RelayMessage }
      this.ws?.send(JSON.stringify(formatResult(payload.id, true)))
      const key = `${params.data.topic}:${params.data.message}`
      if (this.seen.has(key)) return
      this.seen.add(key)
      if (this.seen.size > 2000) this.seen = new Set([...this.seen].slice(-1000))
      this.handlers.forEach((h) => h(params.data))
    }
  }

  async publish(topic: string, message: string, opts: PublishOptions = {}): Promise<void> {
    await this.rpc<boolean>('irn_publish', {
      topic,
      message,
      ttl: opts.ttl ?? 300,
      tag: opts.tag ?? 0,
      ...(opts.prompt ? { prompt: true } : {}),
      ...(opts.attestation ? { attestation: opts.attestation } : {}),
    })
  }

  /**
   * Subscribe to many topics in one round trip (`irn_batchSubscribe`, max 500 per call).
   * Falls back to individual `irn_subscribe` calls if the relay doesn't support batching.
   */
  async batchSubscribe(topics: string[]): Promise<string[]> {
    const todo = [...new Set(topics)].filter((t) => !this.subs.get(t))
    const CHUNK = 500
    for (let i = 0; i < todo.length; i += CHUNK) {
      const chunk = todo.slice(i, i + CHUNK)
      chunk.forEach((t) => this.subs.set(t, ''))
      try {
        const ids = await this.rpc<string[]>('irn_batchSubscribe', { topics: chunk })
        chunk.forEach((t, j) => this.subs.set(t, ids[j] ?? 'batch'))
      } catch (e) {
        chunk.forEach((t) => this.subs.delete(t))
        if ((e as WalletConnectError).code !== -32601) throw e
        for (const t of chunk) await this.subscribe(t)
      }
    }
    return topics.map((t) => this.subs.get(t)!)
  }

  async subscribe(topic: string): Promise<string> {
    const existing = this.subs.get(topic)
    if (existing) return existing
    this.subs.set(topic, '')
    try {
      const id = await this.rpc<string>('irn_subscribe', { topic })
      this.subs.set(topic, id)
      return id
    } catch (e) {
      this.subs.delete(topic)
      throw e
    }
  }

  async unsubscribe(topic: string): Promise<void> {
    const id = this.subs.get(topic)
    this.subs.delete(topic)
    if (id) await this.rpc<boolean>('irn_unsubscribe', { topic, id }).catch(() => {})
  }

  get topics(): string[] {
    return [...this.subs.keys()]
  }
}
