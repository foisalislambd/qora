import { connect, type Socket } from 'node:net'
import { connect as tlsConnect } from 'node:tls'
import { createHash } from 'node:crypto'
import type { RelayStorage, StoredMessage } from './storage.js'

type Reply = string | number | null | Reply[] | Error

/** Minimal RESP2 client (no dependencies): commands, pipelining, pub/sub, AUTH/SELECT, TLS (`rediss://`). */
export class RedisConnection {
  private socket!: Socket
  private buf: Buffer = Buffer.alloc(0)
  private queue: { resolve: (r: Reply) => void; reject: (e: Error) => void }[] = []
  private ready: Promise<void>
  onPush?: (msg: Reply[]) => void
  private closed = false
  subscriber = false

  constructor(readonly url: string) {
    this.ready = this.open()
  }

  private open(): Promise<void> {
    const u = new URL(this.url)
    const port = Number(u.port || 6379)
    const host = u.hostname || '127.0.0.1'
    return new Promise<void>((resolve, reject) => {
      const s = u.protocol === 'rediss:' ? tlsConnect({ host, port, servername: host }) : connect({ host, port })
      this.socket = s
      s.once('error', reject)
      s.once(u.protocol === 'rediss:' ? 'secureConnect' : 'connect', async () => {
        s.off('error', reject)
        s.on('error', (e) => this.failAll(e))
        try {
          if (u.password)
            await this.raw(u.username ? ['AUTH', decodeURIComponent(u.username), decodeURIComponent(u.password)] : ['AUTH', decodeURIComponent(u.password)])
          const db = u.pathname.replace('/', '')
          if (db) await this.raw(['SELECT', db])
          resolve()
        } catch (e) {
          reject(e)
        }
      })
      s.on('data', (d) => this.onData(d))
      s.on('close', () => this.failAll(new Error('Redis connection closed')))
    })
  }

  private failAll(e: Error) {
    const q = this.queue
    this.queue = []
    q.forEach((p) => p.reject(e))
  }

  private onData(d: Buffer) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d
    for (;;) {
      const r = parse(this.buf, 0)
      if (!r) break
      this.buf = this.buf.subarray(r.end)
      const v = r.value
      if (this.subscriber && Array.isArray(v) && (v[0] === 'message' || v[0] === 'pmessage')) {
        this.onPush?.(v)
        continue
      }
      const p = this.queue.shift()
      if (!p) continue
      if (v instanceof Error) p.reject(v)
      else p.resolve(v)
    }
  }

  private raw(args: (string | number)[]): Promise<Reply> {
    return new Promise((resolve, reject) => {
      this.queue.push({ resolve, reject })
      this.socket.write(encode(args))
    })
  }

  async cmd(...args: (string | number)[]): Promise<any> {
    await this.ready
    return this.raw(args)
  }

  /** Send several commands in one write; resolves with all replies. */
  async pipeline(cmds: (string | number)[][]): Promise<any[]> {
    await this.ready
    const ps = cmds.map(() => new Promise<Reply>((resolve, reject) => this.queue.push({ resolve, reject })))
    this.socket.write(Buffer.concat(cmds.map(encode)))
    return Promise.all(ps)
  }

  async close() {
    if (this.closed) return
    this.closed = true
    await this.ready.catch(() => {})
    await new Promise<void>((r) => {
      this.socket.end(() => r())
      setTimeout(r, 200).unref()
    })
  }
}

function encode(args: (string | number)[]): Buffer {
  const parts: Buffer[] = [Buffer.from(`*${args.length}\r\n`)]
  for (const a of args) {
    const b = Buffer.from(String(a))
    parts.push(Buffer.from(`$${b.length}\r\n`), b, Buffer.from('\r\n'))
  }
  return Buffer.concat(parts)
}

function parse(b: Buffer, i: number): { value: Reply; end: number } | null {
  if (i >= b.length) return null
  const nl = b.indexOf('\r\n', i)
  if (nl < 0) return null
  const type = String.fromCharCode(b[i]!)
  const line = b.toString('utf8', i + 1, nl)
  switch (type) {
    case '+':
      return { value: line, end: nl + 2 }
    case '-':
      return { value: new Error(line), end: nl + 2 }
    case ':':
      return { value: Number(line), end: nl + 2 }
    case '$': {
      const n = Number(line)
      if (n < 0) return { value: null, end: nl + 2 }
      if (b.length < nl + 2 + n + 2) return null
      return { value: b.toString('utf8', nl + 2, nl + 2 + n), end: nl + 2 + n + 2 }
    }
    case '*': {
      const n = Number(line)
      if (n < 0) return { value: null, end: nl + 2 }
      const out: Reply[] = []
      let p = nl + 2
      for (let k = 0; k < n; k++) {
        const r = parse(b, p)
        if (!r) return null
        out.push(r.value)
        p = r.end
      }
      return { value: out, end: p }
    }
    default:
      throw new Error(`Unexpected RESP type ${type}`)
  }
}

export interface RedisStorageOptions {
  /** `redis://[user:pass@]host:6379[/db]` or `rediss://…` */
  url: string
  /** Key prefix (default `qora:relay`). */
  prefix?: string
}

/**
 * Redis-backed storage for horizontally scaled relays. Mailboxes are sorted sets of
 * message ids scored by expiry, message bodies are keys with native TTLs, acks are
 * TTL'd keys, and new messages fan out between nodes over Redis pub/sub.
 */
export class RedisStorage implements RelayStorage {
  private r: RedisConnection
  private sub: RedisConnection
  private p: string
  private handlers = new Set<(m: StoredMessage) => void>()
  private subscribed?: Promise<unknown>

  constructor(opts: RedisStorageOptions) {
    this.r = new RedisConnection(opts.url)
    this.sub = new RedisConnection(opts.url)
    this.sub.subscriber = true
    this.p = opts.prefix ?? 'qora:relay'
    this.sub.onPush = (v) => {
      try {
        const m = JSON.parse(String(v[2])) as StoredMessage
        this.handlers.forEach((h) => h(m))
      } catch {}
    }
  }

  /** Resolves once the pub/sub channel is live (call before accepting traffic). */
  async init() {
    this.subscribed ??= this.sub.cmd('SUBSCRIBE', `${this.p}:bus`)
    await this.subscribed
  }

  async addMessage(m: StoredMessage, maxPerTopic: number) {
    const ttlMs = Math.max(1, m.expiresAt - Date.now())
    const digest = createHash('sha256').update(m.message).digest('hex').slice(0, 32)
    const fresh = await this.r.cmd('SET', `${this.p}:dedupe:${m.topic}:${digest}`, '1', 'PX', ttlMs, 'NX')
    if (fresh !== 'OK') return false
    const box = `${this.p}:box:${m.topic}`
    const [, , , , count] = await this.r.pipeline([
      ['SET', `${this.p}:msg:${m.id}`, JSON.stringify(m), 'PX', ttlMs],
      ['ZADD', box, m.expiresAt, m.id],
      ['PEXPIRE', box, ttlMs, 'GT'],
      ['PEXPIRE', box, ttlMs, 'NX'],
      ['ZCARD', box],
    ])
    if (Number(count) > maxPerTopic) await this.r.cmd('ZPOPMIN', box, Number(count) - maxPerTopic)
    return true
  }

  async getMessages(topic: string) {
    const box = `${this.p}:box:${topic}`
    const [, ids] = await this.r.pipeline([
      ['ZREMRANGEBYSCORE', box, '-inf', Date.now()],
      ['ZRANGE', box, 0, -1],
    ])
    if (!ids?.length) return []
    const bodies: (string | null)[] = await this.r.cmd('MGET', ...ids.map((id: string) => `${this.p}:msg:${id}`))
    return bodies.filter((b): b is string => !!b).map((b) => JSON.parse(b) as StoredMessage)
  }

  async markDelivered(clientId: string, m: StoredMessage) {
    await this.r.cmd('SET', `${this.p}:ack:${clientId}:${m.id}`, '1', 'PX', Math.max(1, m.expiresAt - Date.now()))
  }

  async delivered(clientId: string, ids: string[]) {
    if (!ids.length) return new Set<string>()
    const v: (string | null)[] = await this.r.cmd('MGET', ...ids.map((id) => `${this.p}:ack:${clientId}:${id}`))
    return new Set(ids.filter((_, i) => v[i] !== null))
  }

  async broadcast(m: StoredMessage) {
    await this.r.cmd('PUBLISH', `${this.p}:bus`, JSON.stringify(m))
  }

  onBroadcast(fn: (m: StoredMessage) => void) {
    this.handlers.add(fn)
    void this.init()
  }

  async sweep() {} // native TTLs

  async ping() {
    try {
      return (await this.r.cmd('PING')) === 'PONG'
    } catch {
      return false
    }
  }

  async stats() {
    // Approximate counts via SCAN would be expensive; report keyspace size for this prefix lazily.
    return { topics: -1, messages: -1 }
  }

  async close() {
    await Promise.all([this.r.close(), this.sub.close()])
  }
}
