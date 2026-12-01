import { type Hex, bytesToHex, concat, hexToBigInt, hexToBytes, numberToHex, padHex, size, slice, stringToHex, toHex, bytesToUtf8 } from './hex.js'
import { getAddress } from './address.js'
import { id } from './hash.js'

export interface AbiParameter {
  name?: string
  type: string
  internalType?: string
  indexed?: boolean
  components?: readonly AbiParameter[]
}
export interface AbiFunction {
  type: 'function'
  name: string
  inputs: readonly AbiParameter[]
  outputs: readonly AbiParameter[]
  stateMutability?: 'pure' | 'view' | 'nonpayable' | 'payable'
}
export interface AbiEvent {
  type: 'event'
  name: string
  inputs: readonly AbiParameter[]
  anonymous?: boolean
}
export interface AbiError {
  type: 'error'
  name: string
  inputs: readonly AbiParameter[]
}
export type AbiItem =
  AbiFunction | AbiEvent | AbiError | { type: 'constructor' | 'fallback' | 'receive'; inputs?: readonly AbiParameter[]; stateMutability?: string }
export type Abi = readonly AbiItem[]

const ARRAY = /^(.*)\[(\d*)\]$/

function isDynamic(p: AbiParameter): boolean {
  if (p.type === 'string' || p.type === 'bytes') return true
  const m = ARRAY.exec(p.type)
  if (m) return m[2] === '' || isDynamic({ ...p, type: m[1]! })
  if (p.type === 'tuple') return (p.components ?? []).some(isDynamic)
  return false
}

const word = (n: number | bigint) => numberToHex(n, { size: 32 }).slice(2)

function padRight32(h: string): string {
  const len = Math.ceil(h.length / 64) * 64
  return h.padEnd(len, '0')
}

function encodeTuple(params: readonly AbiParameter[], values: readonly unknown[]): string {
  if (params.length !== values.length) throw new Error(`ABI: expected ${params.length} values, got ${values.length}`)
  const parts = params.map((p, i) => ({ dyn: isDynamic(p), data: encodeParam(p, values[i]) }))
  const headSize = parts.reduce((n, p) => n + (p.dyn ? 32 : p.data.length / 2), 0)
  let head = ''
  let tail = ''
  for (const p of parts) {
    if (p.dyn) {
      head += word(headSize + tail.length / 2)
      tail += p.data
    } else head += p.data
  }
  return head + tail
}

function encodeParam(p: AbiParameter, value: unknown): string {
  const t = p.type
  const m = ARRAY.exec(t)
  if (m) {
    const inner = { ...p, type: m[1]! }
    const arr = value as readonly unknown[]
    if (!Array.isArray(arr)) throw new Error(`ABI: expected array for ${t}`)
    if (m[2] !== '' && arr.length !== Number(m[2])) throw new Error(`ABI: expected ${m[2]} items for ${t}`)
    const body = encodeTuple(
      arr.map(() => inner),
      arr,
    )
    return m[2] === '' ? word(arr.length) + body : body
  }
  if (t === 'tuple') {
    const comps = p.components ?? []
    const vals = Array.isArray(value) ? value : comps.map((c) => (value as Record<string, unknown>)[c.name!])
    return encodeTuple(comps, vals)
  }
  if (t === 'address') return padHex(getAddress(value as string).toLowerCase() as Hex).slice(2)
  if (t === 'bool') return word(value ? 1 : 0)
  if (t.startsWith('uint') || t.startsWith('int')) {
    const signed = t.startsWith('int')
    const bits = Number(t.slice(signed ? 3 : 4) || 256)
    let v = BigInt(value as bigint)
    const max = signed ? (1n << BigInt(bits - 1)) - 1n : (1n << BigInt(bits)) - 1n
    const min = signed ? -(1n << BigInt(bits - 1)) : 0n
    if (v > max || v < min) throw new Error(`ABI: ${v} out of range for ${t}`)
    if (v < 0n) v = (1n << 256n) + v
    return word(v)
  }
  if (t === 'string' || t === 'bytes') {
    const h = (t === 'string' ? stringToHex(value as string) : toHex(value as Hex | Uint8Array)).slice(2)
    return word(h.length / 2) + padRight32(h)
  }
  if (t.startsWith('bytes')) {
    const n = Number(t.slice(5))
    const h = toHex(value as Hex | Uint8Array)
    if (size(h) > n) throw new Error(`ABI: value too long for ${t}`)
    return padHex(h, { size: 32, dir: 'right' }).slice(2)
  }
  throw new Error(`ABI: unsupported type ${t}`)
}

/** ABI-encode values for the given parameters. */
export function encodeAbiParameters(params: readonly AbiParameter[], values: readonly unknown[]): Hex {
  return ('0x' + encodeTuple(params, values)) as Hex
}

/** Non-standard packed encoding (abi.encodePacked) for atomic types. */
export function encodePacked(types: readonly string[], values: readonly unknown[]): Hex {
  return concat(
    types.map((t, i) => {
      const v = values[i]
      if (t === 'address') return getAddress(v as string).toLowerCase() as Hex
      if (t === 'string') return stringToHex(v as string)
      if (t === 'bytes') return toHex(v as Hex)
      if (t === 'bool') return v ? '0x01' : '0x00'
      if (t.startsWith('bytes')) return padHex(toHex(v as Hex), { size: Number(t.slice(5)), dir: 'right' })
      const signed = t.startsWith('int')
      const bits = Number(t.slice(signed ? 3 : 4) || 256)
      return numberToHex(v as bigint, { size: bits / 8, signed })
    }),
  )
}

function decodeTuple(params: readonly AbiParameter[], data: Uint8Array, base: number): unknown[] {
  let off = base
  return params.map((p) => {
    if (isDynamic(p)) {
      const ptr = Number(readWord(data, off))
      off += 32
      return decodeParam(p, data, base + ptr)
    }
    const v = decodeParam(p, data, off)
    off += staticSize(p)
    return v
  })
}

function staticSize(p: AbiParameter): number {
  const m = ARRAY.exec(p.type)
  if (m) return Number(m[2]) * staticSize({ ...p, type: m[1]! })
  if (p.type === 'tuple') return (p.components ?? []).reduce((n, c) => n + staticSize(c), 0)
  return 32
}

function readWord(data: Uint8Array, off: number): bigint {
  if (off + 32 > data.length) throw new Error('ABI: data too short')
  return hexToBigInt(bytesToHex(data.subarray(off, off + 32)))
}

function decodeParam(p: AbiParameter, data: Uint8Array, off: number): unknown {
  const t = p.type
  const m = ARRAY.exec(t)
  if (m) {
    const inner = { ...p, type: m[1]! }
    let len: number
    let start = off
    if (m[2] === '') {
      len = Number(readWord(data, off))
      start = off + 32
    } else len = Number(m[2])
    return decodeTuple(
      Array.from({ length: len }, () => inner),
      data,
      start,
    )
  }
  if (t === 'tuple') {
    const comps = p.components ?? []
    const vals = decodeTuple(comps, data, off)
    if (comps.length && comps.every((c) => c.name)) return Object.fromEntries(comps.map((c, i) => [c.name, vals[i]]))
    return vals
  }
  if (t === 'address') return getAddress(bytesToHex(data.subarray(off + 12, off + 32)))
  if (t === 'bool') return readWord(data, off) !== 0n
  if (t.startsWith('uint') || t.startsWith('int')) {
    const v = readWord(data, off)
    if (t.startsWith('int')) {
      return v > (1n << 255n) - 1n ? v - (1n << 256n) : v
    }
    return v
  }
  if (t === 'string' || t === 'bytes') {
    const len = Number(readWord(data, off))
    const bytes = data.subarray(off + 32, off + 32 + len)
    return t === 'string' ? bytesToUtf8(bytes) : bytesToHex(bytes)
  }
  if (t.startsWith('bytes')) return bytesToHex(data.subarray(off, off + Number(t.slice(5))))
  throw new Error(`ABI: unsupported type ${t}`)
}

/** Decode ABI-encoded data into values. */
export function decodeAbiParameters(params: readonly AbiParameter[], data: Hex | Uint8Array): unknown[] {
  const bytes = typeof data === 'string' ? hexToBytes(data) : data
  if (bytes.length === 0 && params.length) throw new Error('ABI: zero data (is the contract deployed?)')
  return decodeTuple(params, bytes, 0)
}

export function formatAbiParameter(p: AbiParameter): string {
  if (p.type.startsWith('tuple')) return `(${(p.components ?? []).map(formatAbiParameter).join(',')})${p.type.slice(5)}`
  return p.type
}

export const toSignature = (item: { name: string; inputs: readonly AbiParameter[] }): string => `${item.name}(${item.inputs.map(formatAbiParameter).join(',')})`

export const toFunctionSelector = (item: AbiFunction | AbiError | string): Hex => slice(id(typeof item === 'string' ? item : toSignature(item)), 0, 4)

export const toEventTopic = (item: AbiEvent | string): Hex => id(typeof item === 'string' ? item : toSignature(item))

function findItem<T extends 'function' | 'event' | 'error'>(abi: Abi, type: T, name: string, argc?: number) {
  const items = abi.filter((i) => i.type === type && (i as AbiFunction).name === name) as (AbiFunction | AbiEvent | AbiError)[]
  if (!items.length) throw new Error(`ABI: ${type} "${name}" not found`)
  return (argc === undefined ? items[0] : (items.find((i) => i.inputs.length === argc) ?? items[0]))!
}

export function encodeFunctionData(p: { abi: Abi; functionName: string; args?: readonly unknown[] }): Hex {
  const fn = findItem(p.abi, 'function', p.functionName, p.args?.length ?? 0) as AbiFunction
  return concat([toFunctionSelector(fn), encodeAbiParameters(fn.inputs, p.args ?? [])])
}

export function decodeFunctionData(p: { abi: Abi; data: Hex }): { functionName: string; args: unknown[] } {
  const sel = slice(p.data, 0, 4)
  const fn = p.abi.find((i) => i.type === 'function' && toFunctionSelector(i as AbiFunction) === sel) as AbiFunction | undefined
  if (!fn) throw new Error(`ABI: selector ${sel} not found`)
  return { functionName: fn.name, args: decodeAbiParameters(fn.inputs, slice(p.data, 4)) }
}

export function decodeFunctionResult(p: { abi: Abi; functionName: string; data: Hex; args?: readonly unknown[] }): unknown {
  const fn = findItem(p.abi, 'function', p.functionName, p.args?.length) as AbiFunction
  const out = decodeAbiParameters(fn.outputs, p.data)
  return out.length === 1 ? out[0] : out
}

/** Decode revert data: Error(string), Panic(uint256) or a custom error from `abi`. */
export function decodeErrorResult(p: { data: Hex; abi?: Abi }): { errorName: string; args: unknown[] } {
  const sel = slice(p.data, 0, 4)
  if (sel === '0x08c379a0') return { errorName: 'Error', args: decodeAbiParameters([{ type: 'string' }], slice(p.data, 4)) }
  if (sel === '0x4e487b71') return { errorName: 'Panic', args: decodeAbiParameters([{ type: 'uint256' }], slice(p.data, 4)) }
  const err = p.abi?.find((i) => i.type === 'error' && toFunctionSelector(i as AbiError) === sel) as AbiError | undefined
  if (!err) throw new Error(`ABI: unknown error selector ${sel}`)
  return { errorName: err.name, args: decodeAbiParameters(err.inputs, slice(p.data, 4)) }
}

/** Topics for eth_getLogs filters: [topic0, ...indexed args]. */
export function encodeEventTopics(p: { abi: Abi; eventName: string; args?: readonly unknown[] }): (Hex | null)[] {
  const ev = findItem(p.abi, 'event', p.eventName) as AbiEvent
  const indexed = ev.inputs.filter((i) => i.indexed)
  const topics: (Hex | null)[] = [toEventTopic(ev)]
  ;(p.args ?? []).forEach((a, i) => {
    const param = indexed[i]
    if (!param || a == null) return topics.push(null)
    topics.push(isDynamic(param) ? id(String(a)) : encodeAbiParameters([param], [a]))
  })
  return topics
}

export function decodeEventLog(p: { abi: Abi; data: Hex; topics: readonly Hex[] }): { eventName: string; args: Record<string, unknown> } {
  const ev = p.abi.find((i) => i.type === 'event' && toEventTopic(i as AbiEvent) === p.topics[0]) as AbiEvent | undefined
  if (!ev) throw new Error('ABI: event not found')
  const nonIndexed = ev.inputs.filter((i) => !i.indexed)
  const decoded = decodeAbiParameters(nonIndexed, p.data)
  const args: Record<string, unknown> = {}
  let ti = 1
  let di = 0
  ev.inputs.forEach((inp, i) => {
    const key = inp.name || String(i)
    if (inp.indexed) {
      const topic = p.topics[ti++]!
      args[key] = isDynamic(inp) ? topic : decodeAbiParameters([inp], topic)[0]
    } else args[key] = decoded[di++]
  })
  return { eventName: ev.name, args }
}

// ---------------------------------------------------------------------------
// Human-readable ABI: "function balanceOf(address owner) view returns (uint256)"

function splitTop(s: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of s) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) {
      out.push(cur.trim())
      cur = ''
    } else cur += ch
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

function parseParam(src: string): AbiParameter {
  let s = src.trim()
  if (s.startsWith('tuple(')) s = s.slice(5)
  if (s.startsWith('(')) {
    let depth = 0
    let end = 0
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '(') depth++
      if (s[i] === ')' && --depth === 0) {
        end = i
        break
      }
    }
    const comps = splitTop(s.slice(1, end)).map(parseParam)
    const rest = s
      .slice(end + 1)
      .trim()
      .split(/\s+/)
      .filter(Boolean)
    const arr = rest[0]?.startsWith('[') ? rest.shift()! : ''
    const p: AbiParameter = { type: 'tuple' + arr, components: comps }
    if (rest.includes('indexed')) p.indexed = true
    const name = rest.filter((r) => !['indexed', 'memory', 'calldata', 'storage'].includes(r)).pop()
    if (name) p.name = name
    return p
  }
  const parts = s.split(/\s+/)
  let type = parts.shift()!
  if (type === 'uint') type = 'uint256'
  if (type === 'int') type = 'int256'
  type = type.replace(/^uint\[/, 'uint256[').replace(/^int\[/, 'int256[')
  const p: AbiParameter = { type }
  if (parts.includes('indexed')) p.indexed = true
  const name = parts.filter((r) => !['indexed', 'memory', 'calldata', 'storage', 'payable'].includes(r)).pop()
  if (name) p.name = name
  return p
}

const paramList = (s: string) => (s.trim() ? splitTop(s).map(parseParam) : [])

/** Parse one human-readable ABI signature into a JSON ABI item. */
export function parseAbiItem(signature: string): AbiItem {
  const s = signature.trim().replace(/;$/, '')
  const m = /^(function|event|error|constructor)\s*([A-Za-z0-9_$]*)\s*\((.*)$/.exec(s)
  if (!m) throw new Error(`Invalid ABI signature: ${signature}`)
  const [, kind, name, rest] = m as unknown as [string, string, string, string]
  let depth = 1
  let i = 0
  for (; i < rest.length && depth; i++) {
    if (rest[i] === '(') depth++
    if (rest[i] === ')') depth--
  }
  const inputs = paramList(rest.slice(0, i - 1))
  const tail = rest.slice(i).trim()
  if (kind === 'event') return { type: 'event', name, inputs, anonymous: /anonymous/.test(tail) }
  if (kind === 'error') return { type: 'error', name, inputs }
  if (kind === 'constructor') return { type: 'constructor', inputs, stateMutability: /payable/.test(tail) ? 'payable' : 'nonpayable' }
  const rm = /returns\s*\((.*)\)\s*$/.exec(tail)
  const mut = (/\b(pure|view|payable)\b/.exec(tail)?.[1] ?? 'nonpayable') as AbiFunction['stateMutability']
  return { type: 'function', name, inputs, outputs: rm ? paramList(rm[1]!) : [], stateMutability: mut }
}

export const parseAbi = (signatures: readonly string[]): Abi => signatures.map(parseAbiItem)

export { getAddress }
