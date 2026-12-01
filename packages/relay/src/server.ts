import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { Duplex } from 'node:stream'
import { randomBytes } from 'node:crypto'
import { verifyRelayJwt } from '@qora/walletconnect'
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
  maxTtl?: number
  maxMessageBytes?: number
  log?: (...a: unknown[]) => void
}

interface StoredMessage {
  id: string
  topic: string
  message: string
  tag: number
  publishedAt: number
  expiresAt: number
  publisher: string
  delivered: Set<string>
}

interface Client {
  id: string // did:key (client id) or anonymous connection id
  conn: WsConnection
  subs: Map<string, string> // topic -> subscription id
  tokens: number
  lastRefill: number
  alive: boolean
  pending: Map<number, string> // outgoing subscription request id -> message id
}

/**
 * Self-hostable relay speaking the WalletConnect IRN JSON-RPC subset that qora's
 * RelayClient uses: irn_publish, irn_subscribe, irn_unsubscribe, irn_batchSubscribe,
 * irn_fetchMessages and server-pushed irn_subscription (with acks).
 * Messages are stored per topic until their TTL (store-and-forward / mailbox).
 */
export function createRelayServer(opts: RelayServerOptions = {}) {
  const log = opts.log ?? (() => {})
  const requireAuth = opts.requireAuth ?? true
  const rate = opts.rateLimit ?? { max: 300, windowMs: 10_000 }
  const maxMailbox = opts.maxMailbox ?? 500
  const maxTtl = opts.maxTtl ?? 30 * 24 * 3600
  const maxBytes = opts.maxMessageBytes ?? 256 * 1024

  const topics = new Map<string, Set<Client>>()
  const mailbox = new Map<string, StoredMessage[]>()
  const clients = new Set<Client>()
  let nextId = Date.now() * 1000

  const reply = (c: Client, id: number, result: unknown) => c.conn.send(JSON.stringify({ id, jsonrpc: '2.0', result }))
  const fail = (c: Client, id: number, code: number, message: string) => c.conn.send(JSON.stringify({ id, jsonrpc: '2.0', error: { code, message } }))

  function deliver(c: Client, m: StoredMessage) {
    const subId = c.subs.get(m.topic)
    if (!subId || m.delivered.has(c.id) || m.publisher === c.id) return
    const id = ++nextId
    c.pending.set(id, m.id)
    m.delivered.add(c.id)
    c.conn.send(JSON.stringify({ id, jsonrpc: '2.0', method: 'irn_subscription', params: { id: subId, data: { topic: m.topic, message: m.message, publishedAt: m.publishedAt, tag: m.tag } } }))
  }

  function sweep() {
    const t = Date.now()
    for (const [topic, list] of mailbox) {
      const kept = list.filter((m) => m.expiresAt > t)
      if (kept.length) mailbox.set(topic, kept)
      else mailbox.delete(topic)
    }
  }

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

  function subscribe(c: Client, topic: string): string {
    let id = c.subs.get(topic)
    if (!id) {
      id = randomBytes(32).toString('hex')
      c.subs.set(topic, id)
      if (!topics.has(topic)) topics.set(topic, new Set())
      topics.get(topic)!.add(c)
    }
    return id
  }

  function handle(c: Client, raw: string) {
    let msg: any
    try {
      msg = JSON.parse(raw)
    } catch {
      return
    }
    if (msg && 'result' in msg) {
      c.pending.delete(msg.id) // ack of irn_subscription
      return
    }
    if (!msg?.method || typeof msg.id !== 'number') return
    if (!allow(c)) return fail(c, msg.id, -32029, 'Rate limit exceeded')
    const p = msg.params ?? {}
    const topicOk = (t: unknown): t is string => typeof t === 'string' && /^[0-9a-f]{64}$/i.test(t)
    switch (msg.method) {
      case 'irn_publish': {
        if (!topicOk(p.topic) || typeof p.message !== 'string') return fail(c, msg.id, -32602, 'Invalid params')
        if (p.message.length > maxBytes) return fail(c, msg.id, -32602, 'Message too large')
        const ttl = Math.min(Math.max(Number(p.ttl) || 300, 10), maxTtl)
        const m: StoredMessage = {
          id: randomBytes(12).toString('hex'), topic: p.topic, message: p.message, tag: Number(p.tag) || 0,
          publishedAt: Date.now(), expiresAt: Date.now() + ttl * 1000, publisher: c.id, delivered: new Set(),
        }
        const list = mailbox.get(p.topic) ?? []
        if (!list.some((x) => x.message === m.message)) {
          list.push(m)
          if (list.length > maxMailbox) list.shift()
          mailbox.set(p.topic, list)
          topics.get(p.topic)?.forEach((sub) => deliver(sub, m))
        }
        return reply(c, msg.id, true)
      }
      case 'irn_subscribe': {
        if (!topicOk(p.topic)) return fail(c, msg.id, -32602, 'Invalid topic')
        const id = subscribe(c, p.topic)
        reply(c, msg.id, id)
        mailbox.get(p.topic)?.forEach((m) => m.expiresAt > Date.now() && deliver(c, m))
        return
      }
      case 'irn_batchSubscribe': {
        const list: unknown[] = Array.isArray(p.topics) ? p.topics : []
        if (!list.every(topicOk)) return fail(c, msg.id, -32602, 'Invalid topics')
        const ids = (list as string[]).map((t) => subscribe(c, t))
        reply(c, msg.id, ids)
        ;(list as string[]).forEach((t) => mailbox.get(t)?.forEach((m) => deliver(c, m)))
        return
      }
      case 'irn_unsubscribe': {
        if (!topicOk(p.topic)) return fail(c, msg.id, -32602, 'Invalid topic')
        c.subs.delete(p.topic)
        topics.get(p.topic)?.delete(c)
        return reply(c, msg.id, true)
      }
      case 'irn_fetchMessages': {
        if (!topicOk(p.topic)) return fail(c, msg.id, -32602, 'Invalid topic')
        const messages = (mailbox.get(p.topic) ?? [])
          .filter((m) => m.publisher !== c.id && m.expiresAt > Date.now())
          .map((m) => ({ topic: m.topic, message: m.message, publishedAt: m.publishedAt, tag: m.tag }))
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
    const auth = authenticate(req)
    if (!auth.ok) {
      socket.end(`HTTP/1.1 ${auth.code} Unauthorized\r\ncontent-type: text/plain\r\n\r\n${auth.reason}`)
      return
    }
    const conn = acceptWebSocket(req, socket, head, maxBytes * 2)
    if (!conn) return
    const c: Client = { id: auth.clientId, conn, subs: new Map(), tokens: rate.max, lastRefill: Date.now(), alive: true, pending: new Map() }
    // Same client id reconnecting replaces its previous connection.
    for (const old of clients) if (old.id === c.id && !c.id.startsWith('anon:')) old.conn.close(4008, 'Replaced by new connection')
    clients.add(c)
    log('connect', c.id)
    conn.onmessage = (t) => handle(c, t)
    conn.onpong = () => (c.alive = true)
    conn.onclose = () => {
      clients.delete(c)
      for (const t of c.subs.keys()) topics.get(t)?.delete(c)
      // Un-acked deliveries become deliverable again on reconnect.
      for (const mid of c.pending.values()) for (const list of mailbox.values()) list.find((m) => m.id === mid)?.delivered.delete(c.id)
      log('disconnect', c.id)
    }
  }

  const server: Server = createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ status: 'ok', clients: clients.size, topics: topics.size, stored: [...mailbox.values()].reduce((n, l) => n + l.length, 0) }))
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
    sweep()
  }, 30_000)
  heartbeat.unref()

  return {
    server,
    listen(port = opts.port ?? 8787, host = opts.host ?? '0.0.0.0'): Promise<{ port: number }> {
      return new Promise((resolve) => server.listen(port, host, () => resolve({ port: (server.address() as { port: number }).port })))
    },
    async close() {
      clearInterval(heartbeat)
      for (const c of clients) c.conn.close(1001, 'server shutdown')
      await new Promise<void>((r) => server.close(() => r()))
    },
    stats: () => ({ clients: clients.size, topics: topics.size }),
  }
}
