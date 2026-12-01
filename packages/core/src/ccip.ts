/**
 * EIP-3668 CCIP-Read: when an `eth_call` reverts with `OffchainLookup`, query the gateway(s)
 * and call back into the contract. Includes the ENS "local batch gateway"
 * (`x-batch-gateway:true`) used by the Universal Resolver.
 */
import {
  type Abi,
  type Address,
  type Hex,
  concat,
  decodeAbiParameters,
  decodeErrorResult,
  encodeAbiParameters,
  isAddressEqual,
  RpcError,
  toFunctionSelector,
} from '@qora/utils'
import { QoraError } from './errors.js'

export const OFFCHAIN_LOOKUP_SELECTOR = '0x556f1830'
export const LOCAL_BATCH_GATEWAY = 'x-batch-gateway:true'
const MAX_DEPTH = 4
const MAX_QUERIES = 256
const TIMEOUT = 10_000

const OFFCHAIN_LOOKUP_ABI: Abi = [
  {
    type: 'error',
    name: 'OffchainLookup',
    inputs: [
      { name: 'sender', type: 'address' },
      { name: 'urls', type: 'string[]' },
      { name: 'callData', type: 'bytes' },
      { name: 'callbackFunction', type: 'bytes4' },
      { name: 'extraData', type: 'bytes' },
    ],
  },
]
const BATCH_QUERY = [
  {
    type: 'tuple[]',
    components: [
      { name: 'sender', type: 'address' },
      { name: 'urls', type: 'string[]' },
      { name: 'data', type: 'bytes' },
    ],
  },
] as const
const QUERY_SELECTOR = toFunctionSelector('query((address,string[],bytes)[])')
const HTTP_ERROR_SELECTOR = toFunctionSelector('HttpError(uint16,string)')
const ERROR_SELECTOR = '0x08c379a0'

export class OffchainLookupError extends QoraError {
  constructor(message: string, cause?: unknown) {
    super(`CCIP-Read failed: ${message}`, { cause })
    this.name = 'OffchainLookupError'
  }
}

export type CcipRequest = (p: { sender: Address; urls: readonly string[]; data: Hex }) => Promise<Hex>

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

/** Default gateway request: tries each URL; `{sender}`/`{data}` templates → GET, otherwise POST JSON. */
export const ccipRequest: CcipRequest = async ({ sender, urls, data }) => {
  let err: Error = new Error('No gateway URLs')
  for (const url of urls) {
    const u = url.replace('{sender}', sender.toLowerCase()).replace('{data}', data)
    if (!/^https?:\/\//.test(u)) {
      err = new Error(`Unsupported gateway URL ${url}`)
      continue
    }
    const post = !url.includes('{data}')
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), TIMEOUT)
    try {
      const res = await fetch(u, {
        method: post ? 'POST' : 'GET',
        signal: ctrl.signal,
        ...(post ? { body: JSON.stringify({ data, sender }), headers: { 'content-type': 'application/json' } } : {}),
      })
      const text = await res.text()
      let result: unknown = text
      let message: string | undefined
      if (res.headers.get('content-type')?.startsWith('application/json')) {
        const j = JSON.parse(text)
        result = j.data
        if (typeof j.message === 'string') message = j.message
      }
      if (!res.ok) {
        err = new HttpError(res.status, message ?? res.statusText)
        continue
      }
      if (typeof result !== 'string' || !/^0x([0-9a-f]{2})*$/i.test(result)) {
        err = new Error('Malformed gateway response')
        continue
      }
      return result as Hex
    } catch (e) {
      err = e as Error
    } finally {
      clearTimeout(t)
    }
  }
  throw err
}

/** Extract revert data from an RPC error. */
export function revertData(e: unknown): Hex | undefined {
  if (!(e instanceof RpcError)) return undefined
  const d = e.data as Hex | { data?: Hex } | undefined
  const hex = typeof d === 'string' ? d : d?.data
  return typeof hex === 'string' && /^0x[0-9a-f]*$/i.test(hex) ? (hex as Hex) : undefined
}

async function localBatch(data: Hex, request: CcipRequest, budget: { queries: number }, depth: number): Promise<Hex> {
  const [queries] = decodeAbiParameters(BATCH_QUERY as any, ('0x' + data.slice(10)) as Hex) as [{ sender: Address; urls: string[]; data: Hex }[]]
  const failures: boolean[] = []
  const responses: Hex[] = []
  await Promise.all(
    queries.map(async (q, i) => {
      try {
        if (q.urls.includes(LOCAL_BATCH_GATEWAY)) {
          if (depth + 1 >= MAX_DEPTH) throw new Error('batch depth exceeded')
          responses[i] = await localBatch(q.data, request, budget, depth + 1)
        } else {
          if (budget.queries-- <= 0) throw new Error('query budget exceeded')
          responses[i] = await request({ sender: q.sender, urls: q.urls, data: q.data })
        }
        failures[i] = false
      } catch (e) {
        failures[i] = true
        responses[i] =
          e instanceof HttpError
            ? concat([HTTP_ERROR_SELECTOR, encodeAbiParameters([{ type: 'uint16' }, { type: 'string' }], [e.status, e.message])])
            : concat([ERROR_SELECTOR, encodeAbiParameters([{ type: 'string' }], [(e as Error).message])])
      }
    }),
  )
  return encodeAbiParameters([{ type: 'bool[]' }, { type: 'bytes[]' }], [failures, responses])
}

/**
 * Resolve an `OffchainLookup` revert. `doCall` performs a raw eth_call (without CCIP handling).
 * Follows nested lookups up to depth 4.
 */
export async function offchainLookup(p: {
  to: Address
  data: Hex
  doCall: (to: Address, data: Hex) => Promise<Hex>
  request?: CcipRequest
  depth?: number
  budget?: { queries: number }
}): Promise<Hex> {
  const depth = p.depth ?? 0
  const budget = p.budget ?? { queries: MAX_QUERIES }
  const request = p.request ?? ccipRequest
  if (depth >= MAX_DEPTH) throw new OffchainLookupError('maximum callback depth exceeded')
  const { args } = decodeErrorResult({ data: p.data, abi: OFFCHAIN_LOOKUP_ABI })
  const [sender, urls, callData, callback, extraData] = args as [Address, string[], Hex, Hex, Hex]
  if (!isAddressEqual(sender, p.to)) throw new OffchainLookupError(`sender ${sender} does not match ${p.to}`)
  let result: Hex
  try {
    if (urls.includes(LOCAL_BATCH_GATEWAY)) {
      if (callData.slice(0, 10).toLowerCase() !== QUERY_SELECTOR) throw new Error('Invalid batch gateway request')
      result = await localBatch(callData, request, budget, 0)
    } else {
      if (budget.queries-- <= 0) throw new Error('query budget exceeded')
      result = await request({ sender, urls, data: callData })
    }
  } catch (e) {
    throw new OffchainLookupError((e as Error).message, e)
  }
  const cbData = concat([callback, encodeAbiParameters([{ type: 'bytes' }, { type: 'bytes' }], [result, extraData])])
  try {
    return await p.doCall(p.to, cbData)
  } catch (e) {
    const rd = revertData(e)
    if (rd?.slice(0, 10).toLowerCase() === OFFCHAIN_LOOKUP_SELECTOR) return offchainLookup({ ...p, data: rd, depth: depth + 1, budget })
    throw e
  }
}
