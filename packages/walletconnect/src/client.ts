import { type ProposalNamespaces, type SessionNamespaces, isConformingNamespaces, getNamespaceChains } from './caip.js'
import { decrypt, deriveSymKey, deserialize, encrypt, generateKeyPair, generateRandomBytes32, hashKey, TYPE_1 } from './crypto.js'
import { toHex } from './encoding.js'
import {
  type JsonRpcPayload, type JsonRpcRequest, formatError, formatRequest, formatResult, isError, isRequest, isResponse,
  RPC_OPTS, SDK_ERRORS, WalletConnectError,
} from './jsonrpc.js'
import { ed25519FromHex } from './jwt.js'
import { DEFAULT_RELAY_URL, RelayClient, type RelayMessage, type WebSocketFactory } from './relay.js'
import { type KeyValueStorage, localKV } from './storage.js'
import type { Metadata, Pairing, ProposalParams, Session, SignClientEvents } from './types.js'
import { formatUri, parseUri } from './uri.js'

const FIVE_MIN = 300
const THIRTY_DAYS = 30 * 24 * 3600
const SEVEN_DAYS = 7 * 24 * 3600
const now = () => Math.floor(Date.now() / 1000)

export interface SignClientOptions {
  projectId?: string
  /** Relay WebSocket URL. Defaults to `wss://relay.walletconnect.org`. */
  relayUrl?: string
  metadata: Metadata
  storage?: KeyValueStorage
  /** Storage key prefix (use different prefixes for multiple clients on one origin). */
  storagePrefix?: string
  webSocket?: WebSocketFactory
  /** Timeout (ms) for responses to our own requests. */
  requestTimeout?: number
}

type Listener<T> = (p: T) => void
type PendingReq = { resolve: (v: any) => void; reject: (e: Error) => void; method: string; timer?: ReturnType<typeof setTimeout> }
type ProposalCtx = {
  id: number
  publicKey: string
  pairingTopic: string
  required: ProposalNamespaces
  optional: ProposalNamespaces
  sessionProperties?: Record<string, string>
  resolve: (s: Session) => void
  reject: (e: Error) => void
}

interface Persisted {
  keys: Record<string, string> // topic -> symKey, `pk:${publicKey}` -> privateKey
  sessions: Session[]
  pairings: Pairing[]
  relaySeed: string
}

/**
 * WalletConnect v2 Sign client written from scratch. Implements both roles:
 * the dApp (proposer) side — `connect`, `request`, `ping`, `disconnect` — and the
 * wallet (responder/controller) side — `pair`, `approve`, `reject`, `respond`, `update`, `extend`, `emit`.
 */
export class SignClient {
  readonly metadata: Metadata
  readonly relay: RelayClient
  private storage: KeyValueStorage
  private prefix: string
  private keys = new Map<string, string>()
  readonly sessions = new Map<string, Session>()
  readonly pairings = new Map<string, Pairing>()
  private pending = new Map<number, PendingReq>()
  private received = new Map<number, { topic: string; method: string }>()
  private proposalsByTopic = new Map<string, ProposalCtx>() // sessionTopic -> ctx (dApp side)
  private proposalsById = new Map<number, ProposalCtx>()
  readonly proposals = new Map<number, ProposalParams>() // wallet side
  private listeners = new Map<string, Set<Listener<any>>>()
  private timeout: number
  private expiryTimer?: ReturnType<typeof setInterval>

  private constructor(opts: SignClientOptions, persisted: Persisted | null) {
    this.metadata = opts.metadata
    this.storage = opts.storage ?? localKV()
    this.prefix = opts.storagePrefix ?? 'wc@2:qora'
    this.timeout = opts.requestTimeout ?? 5 * 60_000
    const seed = persisted?.relaySeed ?? generateRandomBytes32()
    if (persisted) {
      Object.entries(persisted.keys).forEach(([k, v]) => this.keys.set(k, v))
      persisted.sessions.filter((s) => s.expiry > now()).forEach((s) => this.sessions.set(s.topic, s))
      persisted.pairings.filter((p) => p.expiry > now()).forEach((p) => this.pairings.set(p.topic, p))
    }
    this.relay = new RelayClient({
      relayUrl: opts.relayUrl ?? DEFAULT_RELAY_URL,
      projectId: opts.projectId,
      keyPair: ed25519FromHex(seed),
      webSocket: opts.webSocket,
      query: typeof location !== 'undefined' ? { origin: location.origin } : undefined,
    })
    this.relaySeed = seed
    this.relay.onMessage((m) => void this.onMessage(m))
  }
  private relaySeed: string

  static async init(opts: SignClientOptions): Promise<SignClient> {
    const storage = opts.storage ?? localKV()
    const persisted = (await storage.getItem(`${opts.storagePrefix ?? 'wc@2:qora'}:state`)) as Persisted | null
    const client = new SignClient({ ...opts, storage }, persisted)
    await client.relay.connect()
    await Promise.all([...client.sessions.keys(), ...client.pairings.keys()].map((t) => client.relay.subscribe(t)))
    client.startExpiryWatch()
    return client
  }

  // ---------------------------------------------------------------- events
  on<K extends keyof SignClientEvents>(event: K, fn: Listener<SignClientEvents[K]>): () => void {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set())
    this.listeners.get(event)!.add(fn)
    return () => this.off(event, fn)
  }
  off<K extends keyof SignClientEvents>(event: K, fn: Listener<SignClientEvents[K]>) {
    this.listeners.get(event)?.delete(fn)
  }
  private emit<K extends keyof SignClientEvents>(event: K, payload: SignClientEvents[K]) {
    this.listeners.get(event)?.forEach((fn) => {
      try {
        const r = fn(payload) as unknown
        if (r && typeof (r as Promise<unknown>).catch === 'function') (r as Promise<unknown>).catch((e) => console.error('[qora/walletconnect] listener error', e))
      } catch (e) {
        console.error('[qora/walletconnect] listener error', e)
      }
    })
  }

  // ---------------------------------------------------------------- persistence
  private async persist() {
    const state: Persisted = {
      keys: Object.fromEntries(this.keys),
      sessions: [...this.sessions.values()],
      pairings: [...this.pairings.values()],
      relaySeed: this.relaySeed,
    }
    await this.storage.setItem(`${this.prefix}:state`, state)
  }

  private startExpiryWatch() {
    this.expiryTimer = setInterval(() => this.checkExpiry(), 30_000)
    ;(this.expiryTimer as { unref?: () => void }).unref?.()
  }

  private checkExpiry() {
    const t = now()
    for (const s of this.sessions.values()) if (s.expiry <= t) void this.cleanupSession(s.topic).then(() => this.emit('session_expire', { topic: s.topic }))
    for (const p of this.pairings.values()) if (p.expiry <= t) void this.cleanupPairing(p.topic)
  }

  // ---------------------------------------------------------------- transport
  private async publish(topic: string, payload: JsonRpcPayload, opts: { ttl: number; tag: number; prompt?: boolean }) {
    const symKey = this.keys.get(topic)
    if (!symKey) throw new WalletConnectError(1, `No key for topic ${topic}`)
    const message = encrypt({ message: JSON.stringify(payload), symKey })
    await this.relay.publish(topic, message, opts)
  }

  private async sendRequest<R = unknown>(topic: string, method: string, params: unknown, opts: { expiry?: number; timeout?: number } = {}) {
    const req = formatRequest(method, params)
    const o = RPC_OPTS[method]!.req
    const ttl = opts.expiry ? Math.max(o.ttl, opts.expiry - now()) : o.ttl
    const done = new Promise<R>((resolve, reject) => {
      const timeout = opts.timeout ?? this.timeout
      const timer = timeout > 0 ? setTimeout(() => {
        this.pending.delete(req.id)
        reject(new WalletConnectError(8000, `${method} timed out`))
      }, timeout) : undefined
      ;(timer as { unref?: () => void } | undefined)?.unref?.()
      this.pending.set(req.id, { resolve, reject, method, timer })
    })
    await this.publish(topic, req, { ...o, ttl })
    return { id: req.id, done }
  }

  private async sendResult(id: number, topic: string, result: unknown) {
    const method = this.received.get(id)?.method
    this.received.delete(id)
    const o = method ? RPC_OPTS[method]?.res : undefined
    await this.publish(topic, formatResult(id, result), o ?? { ttl: 300, tag: 0 })
  }

  private async sendError(id: number, topic: string, error: { code: number; message: string }, reject = false) {
    const method = this.received.get(id)?.method
    this.received.delete(id)
    const spec = method ? RPC_OPTS[method] : undefined
    const o = (reject && spec?.reject) || spec?.res || { ttl: 300, tag: 0 }
    await this.publish(topic, formatError(id, error), o)
  }

  private async onMessage({ topic, message }: RelayMessage) {
    let symKey = this.keys.get(topic)
    if (!symKey) return
    let payload: JsonRpcPayload
    try {
      const env = deserialize(message)
      if (env.type === TYPE_1 && env.senderPublicKey) {
        const selfPub = this.keys.get(`topicpk:${topic}`)
        const priv = selfPub && this.keys.get(`pk:${selfPub}`)
        if (priv) symKey = deriveSymKey(priv, toHex(env.senderPublicKey))
      }
      payload = JSON.parse(decrypt({ encoded: message, symKey }))
    } catch {
      return
    }
    if (isRequest(payload)) {
      this.received.set(payload.id, { topic, method: payload.method })
      await this.onRequest(topic, payload).catch((e) => console.error('[qora/walletconnect]', e))
    } else if (isResponse(payload)) {
      const p = this.pending.get(payload.id)
      if (!p) return
      this.pending.delete(payload.id)
      if (p.timer) clearTimeout(p.timer)
      if (isError(payload)) p.reject(new WalletConnectError(payload.error.code, payload.error.message, payload.error.data))
      else p.resolve(payload.result)
    }
  }

  private async onRequest(topic: string, req: JsonRpcRequest<any>) {
    const { id, method, params } = req
    switch (method) {
      case 'wc_sessionPropose': {
        const proposal: ProposalParams = { ...params, id, pairingTopic: topic }
        this.proposals.set(id, proposal)
        const pairing = this.pairings.get(topic)
        if (pairing) {
          pairing.peerMetadata = params.proposer?.metadata
          await this.persist()
        }
        this.emit('session_proposal', { id, params: proposal })
        return
      }
      case 'wc_sessionSettle':
        return this.onSessionSettle(topic, id, params)
      case 'wc_sessionUpdate': {
        const s = this.sessions.get(topic)
        if (!s) return this.sendError(id, topic, SDK_ERRORS.INVALID_UPDATE_REQUEST)
        s.namespaces = params.namespaces
        await this.persist()
        await this.sendResult(id, topic, true)
        this.emit('session_update', { id, topic, params })
        return
      }
      case 'wc_sessionExtend': {
        const s = this.sessions.get(topic)
        if (!s || typeof params.expiry !== 'number' || params.expiry > now() + SEVEN_DAYS + 60)
          return this.sendError(id, topic, SDK_ERRORS.INVALID_EXTEND_REQUEST)
        s.expiry = params.expiry
        await this.persist()
        await this.sendResult(id, topic, true)
        this.emit('session_extend', { id, topic })
        return
      }
      case 'wc_sessionPing':
        await this.sendResult(id, topic, true)
        this.emit('session_ping', { id, topic })
        return
      case 'wc_pairingPing':
        await this.sendResult(id, topic, true)
        return
      case 'wc_sessionDelete':
        await this.sendResult(id, topic, true).catch(() => {})
        await this.cleanupSession(topic)
        this.emit('session_delete', { id, topic })
        return
      case 'wc_pairingDelete':
        await this.sendResult(id, topic, true).catch(() => {})
        await this.cleanupPairing(topic)
        this.emit('pairing_delete', { id, topic })
        return
      case 'wc_sessionRequest': {
        const s = this.sessions.get(topic)
        if (!s) return this.sendError(id, topic, SDK_ERRORS.UNAUTHORIZED_METHOD)
        const exp = params.request?.expiryTimestamp
        if (exp && exp < now()) return this.sendError(id, topic, SDK_ERRORS.SESSION_REQUEST_EXPIRED)
        const ns = s.namespaces[params.chainId.split(':')[0]]
        if (!ns || !ns.methods.includes(params.request.method)) return this.sendError(id, topic, SDK_ERRORS.UNAUTHORIZED_METHOD)
        this.emit('session_request', { id, topic, params })
        return
      }
      case 'wc_sessionEvent': {
        const s = this.sessions.get(topic)
        const ns = s?.namespaces[String(params.chainId).split(':')[0]!]
        if (!s || !ns?.events.includes(params.event?.name)) return this.sendError(id, topic, SDK_ERRORS.UNAUTHORIZED_EVENT)
        await this.sendResult(id, topic, true)
        this.emit('session_event', { id, topic, params })
        return
      }
      default:
        return this.sendError(id, topic, SDK_ERRORS.WC_METHOD_UNSUPPORTED)
    }
  }

  private async onSessionSettle(topic: string, id: number, params: any) {
    const ctx = this.proposalsByTopic.get(topic)
    if (!ctx) return this.sendError(id, topic, SDK_ERRORS.INVALID_SESSION_SETTLE_REQUEST)
    if (!isConformingNamespaces(ctx.required, params.namespaces)) {
      await this.sendError(id, topic, SDK_ERRORS.INVALID_SESSION_SETTLE_REQUEST)
      ctx.reject(new WalletConnectError(SDK_ERRORS.SESSION_SETTLEMENT_FAILED.code, 'Wallet approved non-conforming namespaces'))
      return
    }
    const session: Session = {
      topic,
      pairingTopic: ctx.pairingTopic,
      relay: params.relay ?? { protocol: 'irn' },
      expiry: params.expiry,
      acknowledged: true,
      controller: params.controller.publicKey,
      namespaces: params.namespaces,
      requiredNamespaces: ctx.required,
      optionalNamespaces: ctx.optional,
      sessionProperties: params.sessionProperties ?? ctx.sessionProperties,
      self: { publicKey: ctx.publicKey, metadata: this.metadata },
      peer: params.controller,
    }
    this.sessions.set(topic, session)
    this.proposalsByTopic.delete(topic)
    const pairing = this.pairings.get(ctx.pairingTopic)
    if (pairing) {
      pairing.active = true
      pairing.expiry = now() + THIRTY_DAYS
      pairing.peerMetadata = params.controller.metadata
    }
    await this.persist()
    await this.sendResult(id, topic, true)
    ctx.resolve(session)
  }

  // ---------------------------------------------------------------- dApp side

  /**
   * Propose a session. Returns the pairing `uri` (render as QR / deep link) and an
   * `approval()` promise that resolves with the settled session.
   */
  async connect(p: {
    requiredNamespaces?: ProposalNamespaces
    optionalNamespaces?: ProposalNamespaces
    sessionProperties?: Record<string, string>
    pairingTopic?: string
  }): Promise<{ uri?: string; topic: string; approval: () => Promise<Session> }> {
    let topic = p.pairingTopic
    let uri: string | undefined
    if (!topic || !this.pairings.has(topic)) {
      const symKey = generateRandomBytes32()
      topic = hashKey(symKey)
      const expiry = now() + FIVE_MIN
      this.keys.set(topic, symKey)
      this.pairings.set(topic, { topic, expiry, relay: { protocol: 'irn' }, active: false, methods: ['wc_sessionPropose'] })
      uri = formatUri({ topic, symKey, relay: { protocol: 'irn' }, expiryTimestamp: expiry })
      await this.relay.subscribe(topic)
    }
    const self = generateKeyPair()
    this.keys.set(`pk:${self.publicKey}`, self.privateKey)
    await this.persist()

    const required = p.requiredNamespaces ?? {}
    const optional = p.optionalNamespaces ?? {}
    const proposal = {
      requiredNamespaces: required,
      optionalNamespaces: optional,
      relays: [{ protocol: 'irn' }],
      proposer: { publicKey: self.publicKey, metadata: this.metadata },
      expiryTimestamp: now() + FIVE_MIN,
      ...(p.sessionProperties ? { sessionProperties: p.sessionProperties } : {}),
    }
    let resolveS!: (s: Session) => void
    let rejectS!: (e: Error) => void
    const settled = new Promise<Session>((res, rej) => ((resolveS = res), (rejectS = rej)))
    settled.catch(() => {})
    const pairingTopic = topic
    const { id, done } = await this.sendRequest<{ relay: unknown; responderPublicKey: string }>(pairingTopic, 'wc_sessionPropose', proposal, { timeout: FIVE_MIN * 1000 })
    const ctx: ProposalCtx = { id, publicKey: self.publicKey, pairingTopic, required, optional, sessionProperties: p.sessionProperties, resolve: resolveS, reject: rejectS }
    this.proposalsById.set(id, ctx)
    done.then(
      async ({ responderPublicKey }) => {
        const symKey = deriveSymKey(self.privateKey, responderPublicKey)
        const sessionTopic = hashKey(symKey)
        this.keys.set(sessionTopic, symKey)
        this.proposalsByTopic.set(sessionTopic, ctx)
        await this.persist()
        await this.relay.subscribe(sessionTopic)
      },
      (e: Error) => rejectS(e),
    ).catch((e: Error) => rejectS(e)).finally(() => this.proposalsById.delete(id))
    return { uri, topic: pairingTopic, approval: () => settled }
  }

  /** Send a CAIP-27 request over a session and await the wallet's response. */
  async request<T = unknown>(p: { topic: string; chainId: string; request: { method: string; params?: unknown }; expiry?: number }): Promise<T> {
    const s = this.sessions.get(p.topic)
    if (!s) throw new WalletConnectError(SDK_ERRORS.UNAUTHORIZED_METHOD.code, `No session for topic ${p.topic}`)
    if (s.expiry <= now()) {
      await this.cleanupSession(p.topic)
      throw new WalletConnectError(8000, 'Session expired')
    }
    const nsKey = p.chainId.split(':')[0]!
    const ns = s.namespaces[nsKey]
    if (!ns) throw new WalletConnectError(SDK_ERRORS.UNSUPPORTED_CHAINS.code, `Chain ${p.chainId} not in session`)
    if (!getNamespaceChains(ns, nsKey).includes(p.chainId)) throw new WalletConnectError(SDK_ERRORS.UNSUPPORTED_CHAINS.code, `Chain ${p.chainId} not approved`)
    if (!ns.methods.includes(p.request.method)) throw new WalletConnectError(SDK_ERRORS.UNSUPPORTED_METHODS.code, `Method ${p.request.method} not approved`)
    const request = { method: p.request.method, params: p.request.params ?? [], ...(p.expiry ? { expiryTimestamp: p.expiry } : {}) }
    const { done } = await this.sendRequest<T>(p.topic, 'wc_sessionRequest', { request, chainId: p.chainId }, { expiry: p.expiry, timeout: p.expiry ? (p.expiry - now()) * 1000 : this.timeout })
    return done
  }

  async ping(p: { topic: string }): Promise<void> {
    const method = this.sessions.has(p.topic) ? 'wc_sessionPing' : 'wc_pairingPing'
    const { done } = await this.sendRequest(p.topic, method, {}, { timeout: 30_000 })
    await done
  }

  async disconnect(p: { topic: string; reason?: { code: number; message: string } }): Promise<void> {
    const reason = p.reason ?? SDK_ERRORS.USER_DISCONNECTED
    const isSession = this.sessions.has(p.topic)
    try {
      const { done } = await this.sendRequest(p.topic, isSession ? 'wc_sessionDelete' : 'wc_pairingDelete', reason, { timeout: 5_000 })
      void done.catch(() => {})
    } finally {
      if (isSession) await this.cleanupSession(p.topic)
      else await this.cleanupPairing(p.topic)
    }
  }

  // ---------------------------------------------------------------- wallet side

  /** Wallet: pair with a dApp from a `wc:` URI; proposals arrive as `session_proposal` events. */
  async pair(p: { uri: string }): Promise<Pairing> {
    const parsed = parseUri(p.uri)
    if (parsed.expiryTimestamp && parsed.expiryTimestamp < now()) throw new WalletConnectError(1, 'Pairing URI expired')
    const pairing: Pairing = { topic: parsed.topic, expiry: parsed.expiryTimestamp ?? now() + FIVE_MIN, relay: parsed.relay, active: false, methods: parsed.methods }
    this.keys.set(parsed.topic, parsed.symKey)
    this.pairings.set(parsed.topic, pairing)
    await this.persist()
    await this.relay.subscribe(parsed.topic)
    return pairing
  }

  /** Wallet: approve a proposal with the given namespaces. Resolves once the dApp acknowledges settlement. */
  async approve(p: { id: number; namespaces: SessionNamespaces; sessionProperties?: Record<string, string> }): Promise<Session> {
    const proposal = this.proposals.get(p.id)
    if (!proposal) throw new WalletConnectError(1, `Proposal ${p.id} not found`)
    if (!isConformingNamespaces(proposal.requiredNamespaces, p.namespaces))
      throw new WalletConnectError(SDK_ERRORS.UNSUPPORTED_NAMESPACE_KEY.code, 'Namespaces do not satisfy required namespaces')
    const self = generateKeyPair()
    const symKey = deriveSymKey(self.privateKey, proposal.proposer.publicKey)
    const topic = hashKey(symKey)
    this.keys.set(`pk:${self.publicKey}`, self.privateKey)
    this.keys.set(topic, symKey)
    await this.relay.subscribe(topic)
    const session: Session = {
      topic,
      pairingTopic: proposal.pairingTopic,
      relay: { protocol: 'irn' },
      expiry: now() + SEVEN_DAYS,
      acknowledged: false,
      controller: self.publicKey,
      namespaces: p.namespaces,
      requiredNamespaces: proposal.requiredNamespaces,
      optionalNamespaces: proposal.optionalNamespaces ?? {},
      sessionProperties: p.sessionProperties,
      self: { publicKey: self.publicKey, metadata: this.metadata },
      peer: proposal.proposer,
    }
    this.sessions.set(topic, session)
    await this.sendResult(p.id, proposal.pairingTopic, { relay: { protocol: 'irn' }, responderPublicKey: self.publicKey })
    this.proposals.delete(p.id)
    const pairing = this.pairings.get(proposal.pairingTopic)
    if (pairing) Object.assign(pairing, { active: true, expiry: now() + THIRTY_DAYS, peerMetadata: proposal.proposer.metadata })
    await this.persist()
    const { done } = await this.sendRequest(topic, 'wc_sessionSettle', {
      relay: { protocol: 'irn' },
      namespaces: p.namespaces,
      requiredNamespaces: proposal.requiredNamespaces,
      optionalNamespaces: proposal.optionalNamespaces ?? {},
      ...(p.sessionProperties ? { sessionProperties: p.sessionProperties } : {}),
      expiry: session.expiry,
      controller: { publicKey: self.publicKey, metadata: this.metadata },
      pairingTopic: proposal.pairingTopic,
    })
    await done
    session.acknowledged = true
    await this.persist()
    return session
  }

  async reject(p: { id: number; reason?: { code: number; message: string } }) {
    const proposal = this.proposals.get(p.id)
    if (!proposal) return
    await this.sendError(p.id, proposal.pairingTopic, p.reason ?? SDK_ERRORS.USER_REJECTED, true)
    this.proposals.delete(p.id)
  }

  /** Wallet: answer a `session_request`. */
  async respond(p: { topic: string; response: { id: number; result: unknown } | { id: number; error: { code: number; message: string } } }) {
    if ('error' in p.response) await this.sendError(p.response.id, p.topic, p.response.error)
    else await this.sendResult(p.response.id, p.topic, p.response.result)
  }

  async update(p: { topic: string; namespaces: SessionNamespaces }) {
    const s = this.sessions.get(p.topic)
    if (!s || s.controller !== s.self.publicKey) throw new WalletConnectError(SDK_ERRORS.INVALID_UPDATE_REQUEST.code, 'Only the controller can update')
    s.namespaces = p.namespaces
    await this.persist()
    const { done } = await this.sendRequest(p.topic, 'wc_sessionUpdate', { namespaces: p.namespaces })
    await done
  }

  async extend(p: { topic: string }) {
    const s = this.sessions.get(p.topic)
    if (!s || s.controller !== s.self.publicKey) throw new WalletConnectError(SDK_ERRORS.INVALID_EXTEND_REQUEST.code, 'Only the controller can extend')
    s.expiry = now() + SEVEN_DAYS
    await this.persist()
    const { done } = await this.sendRequest(p.topic, 'wc_sessionExtend', { expiry: s.expiry })
    await done
  }

  async emitEvent(p: { topic: string; chainId: string; event: { name: string; data: unknown } }) {
    const { done } = await this.sendRequest(p.topic, 'wc_sessionEvent', { event: p.event, chainId: p.chainId })
    await done
  }

  // ---------------------------------------------------------------- cleanup
  private async cleanupSession(topic: string) {
    const s = this.sessions.get(topic)
    this.sessions.delete(topic)
    this.keys.delete(topic)
    if (s) this.keys.delete(`pk:${s.self.publicKey}`)
    await this.relay.unsubscribe(topic).catch(() => {})
    await this.persist()
  }

  private async cleanupPairing(topic: string) {
    this.pairings.delete(topic)
    this.keys.delete(topic)
    await this.relay.unsubscribe(topic).catch(() => {})
    await this.persist()
  }

  getActiveSessions(): Session[] {
    return [...this.sessions.values()].filter((s) => s.acknowledged && s.expiry > now())
  }

  async destroy() {
    if (this.expiryTimer) clearInterval(this.expiryTimer)
    for (const p of this.pending.values()) if (p.timer) clearTimeout(p.timer)
    await this.relay.disconnect()
  }
}
