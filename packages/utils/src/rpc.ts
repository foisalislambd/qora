export interface RpcRequest {
  method: string
  params?: readonly unknown[] | object
}
export type EIP1193RequestFn = <T = unknown>(args: RpcRequest) => Promise<T>

import { QoraError } from './errors.js'

export class RpcError extends QoraError {
  override name = 'RpcError'
  declare code: number
  data?: unknown
  constructor(code: number, message: string, data?: unknown) {
    super(message, { code })
    this.data = data
  }
}

export interface Transport {
  request: EIP1193RequestFn
  url?: string
}

export interface HttpTransportOptions {
  /** Batch requests issued in the same tick into one JSON-RPC batch. */
  batch?: boolean | { wait?: number; size?: number }
  retryCount?: number
  retryDelay?: number
  timeout?: number
  headers?: Record<string, string>
  fetch?: typeof fetch
}

let nextId = 0

/** Minimal JSON-RPC over HTTP transport with batching, retries and timeout. */
export function http(url: string, opts: HttpTransportOptions = {}): Transport {
  const { retryCount = 2, retryDelay = 150, timeout = 10_000, headers = {} } = opts
  const doFetch = opts.fetch ?? ((...a: Parameters<typeof fetch>) => globalThis.fetch(...a))
  const batchCfg = opts.batch ? (typeof opts.batch === 'object' ? opts.batch : {}) : null
  let queue: { body: object; resolve: (v: unknown) => void; reject: (e: unknown) => void }[] = []
  let timer: ReturnType<typeof setTimeout> | undefined

  async function post(body: unknown): Promise<unknown> {
    let lastErr: unknown
    for (let attempt = 0; attempt <= retryCount; attempt++) {
      const ctrl = new AbortController()
      const t = setTimeout(() => ctrl.abort(), timeout)
      try {
        const res = await doFetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...headers },
          body: JSON.stringify(body, (_, v) => (typeof v === 'bigint' ? '0x' + v.toString(16) : v)),
          signal: ctrl.signal,
        })
        if (res.status >= 500 || res.status === 429) throw new RpcError(-32000 - res.status, `HTTP ${res.status}`)
        if (!res.ok) throw new RpcError(-32000, `HTTP ${res.status}: ${await res.text()}`)
        return await res.json()
      } catch (e) {
        lastErr = e
        if (e instanceof RpcError && e.code === -32000) break
        if (attempt < retryCount) await new Promise((r) => setTimeout(r, retryDelay * 2 ** attempt))
      } finally {
        clearTimeout(t)
      }
    }
    throw lastErr
  }

  const unwrap = (r: { result?: unknown; error?: { code: number; message: string; data?: unknown } }) => {
    if (r.error) throw new RpcError(r.error.code, r.error.message, r.error.data)
    return r.result
  }

  const unwrapError = (r: any) =>
    r?.error ? new RpcError(r.error.code, r.error.message, r.error.data) : new RpcError(-32603, 'Invalid batch response')

  async function flush() {
    const items = queue
    queue = []
    timer = undefined
    try {
      const raw = await post(items.map((i) => i.body))
      if (!Array.isArray(raw)) throw unwrapError(raw)
      const res = raw as { id: number }[]
      const byId = new Map(res.map((r) => [r.id, r]))
      for (const it of items) {
        const r = byId.get((it.body as { id: number }).id)
        if (!r) it.reject(new RpcError(-32603, 'Missing batch response'))
        else
          try {
            it.resolve(unwrap(r as never))
          } catch (e) {
            it.reject(e)
          }
      }
    } catch (e) {
      items.forEach((i) => i.reject(e))
    }
  }

  const request = (async ({ method, params }: RpcRequest) => {
    const body = { jsonrpc: '2.0', id: ++nextId, method, params: params ?? [] }
    if (!batchCfg) return unwrap((await post(body)) as never)
    return new Promise<unknown>((resolve, reject) => {
      queue.push({ body, resolve, reject })
      if (queue.length >= (batchCfg.size ?? 100)) {
        clearTimeout(timer)
        void flush()
      } else if (!timer) timer = setTimeout(flush, batchCfg.wait ?? 0)
    })
  }) as EIP1193RequestFn
  return { request, url }
}

/** Try transports in order until one succeeds (user/revert errors are not retried). */
export function fallback(transports: Transport[]): Transport {
  const request = (async (args: RpcRequest) => {
    let err: unknown
    for (const t of transports) {
      try {
        return await t.request(args)
      } catch (e) {
        err = e
        if (e instanceof RpcError && e.code > -32000 && e.code !== -32603) throw e
      }
    }
    throw err
  }) as EIP1193RequestFn
  return { request }
}

/** Wrap any EIP-1193 provider as a transport. */
export const custom = (provider: { request: (a: RpcRequest) => Promise<unknown> }): Transport => ({
  request: ((a: RpcRequest) => provider.request(a)) as EIP1193RequestFn,
})
