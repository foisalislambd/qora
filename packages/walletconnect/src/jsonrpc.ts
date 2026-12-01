import { QoraError } from '@qora/utils'
export interface JsonRpcRequest<P = unknown> {
  id: number
  jsonrpc: '2.0'
  method: string
  params: P
}
export interface JsonRpcResult<R = unknown> {
  id: number
  jsonrpc: '2.0'
  result: R
}
export interface JsonRpcError {
  id: number
  jsonrpc: '2.0'
  error: { code: number; message: string; data?: unknown }
}
export type JsonRpcResponse<R = unknown> = JsonRpcResult<R> | JsonRpcError
export type JsonRpcPayload = JsonRpcRequest | JsonRpcResponse

let last = 0
/** Unique-ish id: ms timestamp * 1000 + 3 random digits (matches reference SDK). */
export function payloadId(entropy = 3): number {
  const id = Date.now() * 10 ** entropy + Math.floor(Math.random() * 10 ** entropy)
  last = id > last ? id : last + 1
  return last
}

export const formatRequest = <P>(method: string, params: P, id = payloadId()): JsonRpcRequest<P> => ({ id, jsonrpc: '2.0', method, params })
export const formatResult = <R>(id: number, result: R): JsonRpcResult<R> => ({ id, jsonrpc: '2.0', result })
export const formatError = (id: number, error: { code: number; message: string; data?: unknown }): JsonRpcError => ({ id, jsonrpc: '2.0', error })

export const isRequest = (p: unknown): p is JsonRpcRequest => typeof p === 'object' && p !== null && 'method' in p
export const isResponse = (p: unknown): p is JsonRpcResponse => typeof p === 'object' && p !== null && ('result' in p || 'error' in p)
export const isError = (p: unknown): p is JsonRpcError => typeof p === 'object' && p !== null && 'error' in p

/** Sign/pairing method → IRN publish options (ttl seconds, tag). From the WC RPC methods spec. */
export const RPC_OPTS: Record<
  string,
  { req: { ttl: number; tag: number; prompt?: boolean }; res: { ttl: number; tag: number }; reject?: { ttl: number; tag: number } }
> = {
  wc_pairingDelete: { req: { ttl: 86400, tag: 1000 }, res: { ttl: 86400, tag: 1001 } },
  wc_pairingPing: { req: { ttl: 30, tag: 1002 }, res: { ttl: 30, tag: 1003 } },
  wc_sessionPropose: { req: { ttl: 300, tag: 1100, prompt: true }, res: { ttl: 300, tag: 1101 }, reject: { ttl: 300, tag: 1120 } },
  wc_sessionSettle: { req: { ttl: 300, tag: 1102 }, res: { ttl: 300, tag: 1103 } },
  wc_sessionUpdate: { req: { ttl: 86400, tag: 1104 }, res: { ttl: 86400, tag: 1105 } },
  wc_sessionExtend: { req: { ttl: 86400, tag: 1106 }, res: { ttl: 86400, tag: 1107 } },
  wc_sessionRequest: { req: { ttl: 300, tag: 1108, prompt: true }, res: { ttl: 300, tag: 1109 } },
  wc_sessionEvent: { req: { ttl: 300, tag: 1110 }, res: { ttl: 300, tag: 1111 } },
  wc_sessionDelete: { req: { ttl: 86400, tag: 1112 }, res: { ttl: 86400, tag: 1113 } },
  wc_sessionPing: { req: { ttl: 30, tag: 1114 }, res: { ttl: 30, tag: 1115 } },
  wc_sessionAuthenticate: { req: { ttl: 3600, tag: 1116, prompt: true }, res: { ttl: 3600, tag: 1117 }, reject: { ttl: 300, tag: 1118 } },
}

/** SDK error codes (subset of the WC spec "Error codes"). */
export const SDK_ERRORS = {
  INVALID_METHOD: { code: 1001, message: 'Invalid method' },
  INVALID_EVENT: { code: 1002, message: 'Invalid event' },
  INVALID_UPDATE_REQUEST: { code: 1003, message: 'Invalid update request' },
  INVALID_EXTEND_REQUEST: { code: 1004, message: 'Invalid extend request' },
  INVALID_SESSION_SETTLE_REQUEST: { code: 1005, message: 'Invalid session settle request' },
  UNAUTHORIZED_METHOD: { code: 3001, message: 'Unauthorized method' },
  UNAUTHORIZED_EVENT: { code: 3002, message: 'Unauthorized event' },
  USER_REJECTED: { code: 5000, message: 'User rejected.' },
  USER_REJECTED_CHAINS: { code: 5001, message: 'User rejected chains.' },
  USER_REJECTED_METHODS: { code: 5002, message: 'User rejected methods.' },
  UNSUPPORTED_CHAINS: { code: 5100, message: 'Unsupported chains.' },
  UNSUPPORTED_METHODS: { code: 5101, message: 'Unsupported methods.' },
  UNSUPPORTED_EVENTS: { code: 5102, message: 'Unsupported events.' },
  UNSUPPORTED_ACCOUNTS: { code: 5103, message: 'Unsupported accounts.' },
  UNSUPPORTED_NAMESPACE_KEY: { code: 5104, message: 'Unsupported namespace key.' },
  USER_DISCONNECTED: { code: 6000, message: 'User disconnected.' },
  SESSION_SETTLEMENT_FAILED: { code: 7000, message: 'Session settlement failed.' },
  WC_METHOD_UNSUPPORTED: { code: 10001, message: 'Unsupported wc_ method.' },
  SESSION_REQUEST_EXPIRED: { code: 8000, message: 'Session request expired.' },
} as const

export class WalletConnectError extends QoraError {
  override name = 'WalletConnectError'
  declare code: number
  data?: unknown
  constructor(code: number, message: string, data?: unknown) {
    super(message, { code })
    this.data = data
  }
}
