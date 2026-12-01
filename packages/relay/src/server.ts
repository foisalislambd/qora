import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { Duplex } from 'node:stream'
import { randomBytes } from 'node:crypto'
import { verifyRelayJwt } from '@qora/walletconnect'
import { Metrics } from './metrics.js'
import { MemoryStorage, type RelayStorage, type StoredMessage } from './storage.js'
import { acceptWebSocket, type WsConnection } from './ws.js'

export interface RelayServerOptions {
  port?: number
  host?: string
  /** If set, only these project ids may connect. */
  projectIds?: string[]
  /** Require a valid did:key JWT in `?auth=` / `Authorization: Bearer` (default true). */
  requireAuth?: boolean
  /** Max messages per client per window (default 300 / 10s). */
  rateLimit?: { max: number; windowMs: number }
  /** Max stored messages per topic (default 500). */
  maxMailbox?: number
  /** Max TTL in seconds (default 30 days). */
  maxTtl?: number
  maxMessageBytes?: number
  /** Max concurrent WebSocket connections on this node (default 50 000). */
  maxConnections?: number
  /** Max subscriptions per connection (default 1000). */
  maxSubscriptions?: number
  /** Storage backend; use `RedisStorage` to run several nodes behind a load balancer. Default: in-memory. */
  storage?: RelayStorage
  /** Node id reported by /health and /metrics (default: random). */
  nodeId?: string
  /** Protect `/metrics` with a bearer token. */
  metricsToken?: string
  log?: (...a: unknown[]) => void
}

interface Client {
  id: string // did:key (client id) or anonymous connection id
  conn: WsConnection
  subs: Map<string, string> // topic -> subscription id
  tokens: number
  lastRefill: number
  alive: boolean
  inflight: Map<number, StoredMessage> // outgoing irn_subscription id -> message
  sent: Set<string> // message ids pushed on this connection (avoid duplicates while un-acked)
}

const VERSION = '0.2.0'

/**
 * Self-hostable relay speaking the WalletConnect IRN JSON-RPC subset: irn_publish,
 * irn_subscribe, irn_batchSubscribe, irn_unsubscribe, irn_batchUnsubscribe,
 * irn_fetchMessages and server-pushed irn_subscription (with acks).
 * Messages are stored per topic until their TTL (store-and-forward). With a shared
 * storage (Redis) any number of nodes can serve the same clients.
 */
export function createRelayServer(opts: RelayServerOptions = {}) {
  const log = opts.log ?? (() => {})
  const requireAuth = opts.requireAuth ?? true
  const rate = opts.rateLimit ?? { max: 300, windowMs: 10_000 }
  const maxMailbox = opts.maxMailbox ?? 500
  const maxTtl = opts.maxTtl ?? 30 * 24 * 3600
  const maxBytes = opts.maxMessageBytes ?? 256 * 1024
  const maxConnections = opts.maxConnections ?? 50_000
  const maxSubs = opts.maxSubscriptions ?? 1000
  const storage = opts.storage ?? new MemoryStorage()
  const nodeId = opts.nodeId ?? randomBytes(4).toString('hex')
  const startedAt = Date.now()

  const topics = new Map<string, Set<Client>>()
  const clients = new Set<Client>()
  let nextId = Date.now() * 1000
  let draining = false

  const metrics = new Metrics()
  const mConn = metrics.counter('qora_relay_connections_total', 'WebSocket connections accepted')
  const mRejected = metrics.counter('qora_relay_connections_rejected_total', 'Connections rejected (auth, project id, capacity)')
  const mPublished = metrics.counter('qora_relay_messages_published_total', 'Messages accepted via irn_publish')
  const mDuplicate = metrics.counter('qora_relay_messages_duplicate_total', 'Duplicate publishes ignored')
  const mDelivered = metrics.counter('qora_relay_messages_delivered_total', 'irn_subscription pushes sent')
  const mAcked = metrics.counter('qora_relay_messages_acked_total', 'irn_subscription acks received')
  const mRate = metrics.counter('qora_relay_rate_limited_total', 'Requests rejected by the rate limiter')
  const mRpc = metrics.counter('qora_relay_rpc_total', 'JSON-RPC requests by method')
  const mErrors = metrics.counter('qora_relay_errors_total', 'Internal errors')
  metrics.gauge('qora_relay_clients', 'Connected clients on this node', () => clients.size)
  metrics.gauge('qora_relay_topics', 'Topics with live subscribers on this node', () => topics.size)
  metrics.gauge('qora_relay_uptime_seconds', 'Process uptime', () => Math.round((Date.now() - startedAt) / 1000))

  const send = (c: Client, o: unknown) => c.conn.send(JSON.stringify(o))
  const reply = (c: Client, id: number, result: unknown) => send(c, { id, jsonrpc: '2.0', result })
  const fail = (c: Client, id: number, code: number, message: string) => send(c, { id, jsonrpc: '2.0', error: { code, message } })

  function push(c: Client, m: StoredMessage) {
    const subId = c.subs.get(m.topic)
    if (!subId || m.publisher === c.id || c.sent.has(m.id) || m.expiresAt <= Date.now()) return
    const id = ++nextId
    c.inflight.set(id, m)
    c.sent.add(m.id)
    if (c.sent.size > 10_000) c.sent = new Set([...c.sent].slice(-5_000))
    mDelivered()
    send(c, {
      id,
      jsonrpc: '2.0',
      method: 'irn_subscription',
      params: {
        id: subId,
        data: { topic: m.topic, message: m.message, publishedAt: m.publishedAt, tag: m.tag, ...(m.attestation ? { attestation: m.attestation } : {}) },
      },
    })
  }

  /** Deliver stored messages for a topic that this client hasn't acked yet. */
  async function flushMailbox(c: Client, topic: string) {
    const list = (await storage.getMessages(topic)).filter((m) => m.publisher !== c.id && !c.sent.has(m.id))
    if (!list.length) return
    const acked = await storage.delivered(
      c.id,
      list.map((m) => m.id),
    )
    list.filter((m) => !acked.has(m.id)).forEach((m) => push(c, m))
  }

  // Fan-out from any node (including this one via the storage bus).
  storage.onBroadcast((m) => topics.get(m.topic)?.forEach((c) => push(c, m)))

  function allow(c: Client): boolean {
    const t = Date.now()
    const elapsed = t - c.lastRefill
    if (elapsed > 0) {
      c.tokens = Math.min(rate.max, c.tokens + (elapsed / rate.windowMs) * rate.max)
      c.lastRefill = t
    }
    if (c.tokens < 1) return false
    c.tokens -= 1
    return true
  }

  function subscribe(c: Client, topic: string): string | null {
    let id = c.subs.get(topic)
    if (!id) {
      if (c.subs.size >= maxSubs) return null
      id = randomBytes(32).toString('hex')
      c.subs.set(topic, id)
      if (!topics.has(topic)) topics.set(topic, new Set())
      topics.get(topic)!.add(c)
    }
    return id
  }

  function unsubscribe(c: Client, topic: string) {
    c.subs.delete(topic)
    const set = topics.get(topic)
    set?.delete(c)
    if (set && !set.size) topics.delete(topic)
  }

  const topicOk = (t: unknown): t is string => typeof t === 'string' && /^[0-9a-f]{64}$/i.test(t)

  async function handle(c: Client, raw: string) {
    let msg: any
    try {
      msg = JSON.parse(raw)
    } catch {
      return
    }
    if (msg && ('result' in msg || 'error' in msg)) {
      const m = c.inflight.get(msg.id) // ack of irn_subscription
      if (m) {
        c.inflight.delete(msg.id)
        mAcked()
        await storage.markDelivered(c.id, m)
      }
      return
    }
    if (!msg?.method || typeof msg.id !== 'number') return
    mRpc({ method: String(msg.method).slice(0, 40) })
    if (!allow(c)) {
      mRate()
      return fail(c, msg.id, -32029, 'Rate limit exceeded')
    }
    const p = msg.params ?? {}
    switch (msg.method) {
      case 'irn_publish': {
        if (!topicOk(p.topic) || typeof p.message !== 'string') return fail(c, msg.id, -32602, 'Invalid params')
        if (p.message.length > maxBytes) return fail(c, msg.id, -32602, 'Message too large')
        const ttl = Math.min(Math.max(Number(p.ttl) || 300, 10), maxTtl)
        const m: StoredMessage = {
          id: randomBytes(12).toString('hex'),
          topic: p.topic.toLowerCase(),
          message: p.message,
          tag: Number(p.tag) || 0,
          publishedAt: Date.now(),
          expiresAt: Date.now() + ttl * 1000,
          publisher: c.id,
          ...(typeof p.attestation === 'string' && p.attestation.length < 4096 ? { attestation: p.attestation } : {}),
        }
        if (await storage.addMessage(m, maxMailbox)) {
          mPublished({ tag: String(m.tag) })
          await storage.broadcast(m)
        } else mDuplicate()
        return reply(c, msg.id, true)
      }
      case 'irn_subscribe': {
        if (!topicOk(p.topic)) return fail(c, msg.id, -32602, 'Invalid topic')
        const topic = p.topic.toLowerCase()
        const id = subscribe(c, topic)
        if (!id) return fail(c, msg.id, -32600, 'Subscription limit reached')
        reply(c, msg.id, id)
        return flushMailbox(c, topic)
      }
      case 'irn_batchSubscribe': {
        const list: unknown[] = Array.isArray(p.topics) ? p.topics : []
        if (!list.length || list.length > 500 || !list.every(topicOk)) return fail(c, msg.id, -32602, 'Invalid topics')
        const ts = (list as string[]).map((t) => t.toLowerCase())
        const ids = ts.map((t) => subscribe(c, t))
        if (ids.some((x) => !x)) return fail(c, msg.id, -32600, 'Subscription limit reached')
        reply(c, msg.id, ids)
        for (const t of ts) await flushMailbox(c, t)
        return
      }
      case 'irn_unsubscribe': {
        if (!topicOk(p.topic)) return fail(c, msg.id, -32602, 'Invalid topic')
        unsubscribe(c, p.topic.toLowerCase())
        return reply(c, msg.id, true)
      }
      case 'irn_batchUnsubscribe': {
        const subs: { topic: string }[] = Array.isArray(p.subscriptions) ? p.subscriptions : []
        subs.forEach((s) => topicOk(s?.topic) && unsubscribe(c, s.topic.toLowerCase()))
        return reply(c, msg.id, true)
      }
      case 'irn_fetchMessages': {
        if (!topicOk(p.topic)) return fail(c, msg.id, -32602, 'Invalid topic')
        const messages = (await storage.getMessages(p.topic.toLowerCase()))
          .filter((m) => m.publisher !== c.id)
          .map((m) => ({
            topic: m.topic,
            message: m.message,
            publishedAt: m.publishedAt,
            tag: m.tag,
            ...(m.attestation ? { attestation: m.attestation } : {}),
          }))
        return reply(c, msg.id, { messages, hasMore: false })
      }
      default:
        return fail(c, msg.id, -32601, `Method ${msg.method} not supported`)
    }
  }

  function authenticate(req: IncomingMessage): { ok: true; clientId: string } | { ok: false; code: number; reason: string } {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const projectId = url.searchParams.get('projectId')
    if (opts.projectIds && (!projectId || !opts.projectIds.includes(projectId))) return { ok: false, code: 401, reason: 'Invalid projectId' }
    const header = req.headers.authorization
    const jwt = url.searchParams.get('auth') ?? (header?.startsWith('Bearer ') ? header.slice(7) : null)
    if (!jwt) return requireAuth ? { ok: false, code: 401, reason: 'Missing auth' } : { ok: true, clientId: `anon:${randomBytes(8).toString('hex')}` }
    try {
      return { ok: true, clientId: verifyRelayJwt(jwt).iss }
    } catch (e) {
      return { ok: false, code: 401, reason: (e as Error).message }
    }
  }

  function onUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    if (draining || clients.size >= maxConnections) {
      mRejected({ reason: 'capacity' })
      socket.end('HTTP/1.1 503 Service Unavailable\r\nretry-after: 5\r\ncontent-type: text/plain\r\n\r\nRelay at capacity')
      return
    }
    const auth = authenticate(req)
    if (!auth.ok) {
      mRejected({ reason: 'auth' })
      socket.end(`HTTP/1.1 ${auth.code} Unauthorized\r\ncontent-type: text/plain\r\n\r\n${auth.reason}`)
      return
    }
    const conn = acceptWebSocket(req, socket, head, maxBytes * 2)
    if (!conn) return
    const c: Client = { id: auth.clientId, conn, subs: new Map(), tokens: rate.max, lastRefill: Date.now(), alive: true, inflight: new Map(), sent: new Set() }
    // Same client id reconnecting replaces its previous connection on this node.
    for (const old of clients) if (old.id === c.id && !c.id.startsWith('anon:')) old.conn.close(4008, 'Replaced by new connection')
    clients.add(c)
    mConn()
    log('connect', c.id)
    conn.onmessage = (t) =>
      void handle(c, t).catch((e) => {
        mErrors()
        log('error', (e as Error).message)
      })
    conn.onpong = () => (c.alive = true)
    conn.onclose = () => {
      clients.delete(c)
      for (const t of [...c.subs.keys()]) unsubscribe(c, t)
      log('disconnect', c.id)
    }
  }

  const json = (res: import('node:http').ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' })
    res.end(JSON.stringify(body))
  }

  const server: Server = createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0]
    if (path === '/health' || path === '/healthz') {
      return void storage.stats().then((s) =>
        json(res, 200, {
          status: 'ok',
          version: VERSION,
          node: nodeId,
          uptime: Math.round((Date.now() - startedAt) / 1000),
          clients: clients.size,
          topics: topics.size,
          stored: s.messages,
        }),
      )
    }
    if (path === '/ready' || path === '/readyz') {
      return void storage.ping().then((ok) => json(res, ok && !draining ? 200 : 503, { ready: ok && !draining, storage: ok, draining }))
    }
    if (path === '/metrics') {
      if (opts.metricsToken && req.headers.authorization !== `Bearer ${opts.metricsToken}`) return json(res, 401, { error: 'unauthorized' })
      return void metrics.render().then((body) => {
        res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4' })
        res.end(body.replace(/^(qora_relay_\w+)(\{[^}]*\})? /gm, (_m, n, l) => `${n}{${[`node="${nodeId}"`, l?.slice(1, -1)].filter(Boolean).join(',')}} `))
      })
    }
    res.writeHead(426, { 'content-type': 'text/plain' })
    res.end('qora relay: connect with a WebSocket')
  })
  server.on('upgrade', onUpgrade)

  const heartbeat = setInterval(() => {
    for (const c of clients) {
      if (!c.alive) {
        c.conn.close(1001, 'heartbeat timeout')
        continue
      }
      c.alive = false
      c.conn.ping()
    }
    void storage.sweep().catch(() => mErrors())
    // Re-deliver un-acked messages older than 30s.
    const t = Date.now()
    for (const c of clients)
      for (const [id, m] of c.inflight)
        if (t - m.publishedAt > 30_000 && m.expiresAt > t) {
          c.inflight.delete(id)
          c.sent.delete(m.id)
          push(c, m)
        }
  }, 30_000)
  heartbeat.unref()

  return {
    server,
    nodeId,
    metrics,
    storage,
    async listen(port = opts.port ?? 8787, host = opts.host ?? '0.0.0.0'): Promise<{ port: number }> {
      await (storage as { init?: () => Promise<void> }).init?.()
      return new Promise((resolve) => server.listen(port, host, () => resolve({ port: (server.address() as { port: number }).port })))
    },
    /** Graceful shutdown: stop accepting, tell clients to reconnect elsewhere (1012), close storage. */
    async close() {
      draining = true
      clearInterval(heartbeat)
      for (const c of clients) c.conn.close(1012, 'service restart')
      await new Promise<void>((r) => server.close(() => r()))
      await storage.close()
    },
    stats: () => ({ clients: clients.size, topics: topics.size }),
  }
}
