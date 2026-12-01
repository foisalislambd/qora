/** Base class for every error thrown by qora packages. `instanceof QoraError` works across packages. */
export class QoraError extends Error {
  override name = 'QoraError'
  /** JSON-RPC / EIP-1193 code when applicable. */
  code?: number
  /** One-line human message without details. */
  shortMessage: string
  details?: string
  override cause?: unknown
  constructor(message: string, opts: { code?: number; cause?: unknown; details?: string } = {}) {
    const details = opts.details ?? (opts.cause instanceof Error ? opts.cause.message : undefined)
    super(details && details !== message ? `${message}\n\nDetails: ${details}` : message)
    this.shortMessage = message
    this.code = opts.code
    this.cause = opts.cause
    this.details = details
  }
  /** Walk the `cause` chain; returns the first error matching `fn` (or the deepest one). */
  walk(fn?: (e: unknown) => boolean): unknown {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    let e: unknown = this
    while (e && typeof e === 'object') {
      if (fn?.(e)) return e
      const next = (e as { cause?: unknown }).cause
      if (!next) return fn ? null : e
      e = next
    }
    return fn ? null : e
  }
}

/** Standard EIP-1193 / EIP-1474 provider error codes. */
export const ProviderErrorCode = {
  UserRejectedRequest: 4001,
  Unauthorized: 4100,
  UnsupportedMethod: 4200,
  Disconnected: 4900,
  ChainDisconnected: 4901,
  UnrecognizedChain: 4902,
  InvalidInput: -32000,
  ResourceNotFound: -32001,
  ResourceUnavailable: -32002,
  TransactionRejected: -32003,
  MethodNotSupported: -32004,
  LimitExceeded: -32005,
  ParseError: -32700,
  InvalidRequest: -32600,
  MethodNotFound: -32601,
  InvalidParams: -32602,
  InternalError: -32603,
} as const

export class TimeoutError extends QoraError {
  override name = 'TimeoutError'
  constructor(what: string, ms: number) {
    super(`${what} timed out after ${ms}ms`)
  }
}
