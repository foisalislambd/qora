/** A 0x-prefixed hexadecimal string. */
export type Hex = `0x${string}`
export type ByteArray = Uint8Array

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'))
const enc = /* @__PURE__ */ new TextEncoder()
const dec = /* @__PURE__ */ new TextDecoder()

export function isHex(value: unknown, { strict = true }: { strict?: boolean } = {}): value is Hex {
  if (typeof value !== 'string' || !value.startsWith('0x')) return false
  return strict ? /^0x[0-9a-fA-F]*$/.test(value) : true
}

export function bytesToHex(bytes: Uint8Array): Hex {
  let s = '0x'
  for (let i = 0; i < bytes.length; i++) s += HEX[bytes[i]!]
  return s as Hex
}

export function hexToBytes(hex: string): Uint8Array {
  let h = hex.startsWith('0x') || hex.startsWith('0X') ? hex.slice(2) : hex
  if (h.length % 2) h = '0' + h
  if (!/^[0-9a-fA-F]*$/.test(h)) throw new Error(`Invalid hex: ${hex}`)
  const out = new Uint8Array(h.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16)
  return out
}

export const utf8ToBytes = (s: string): Uint8Array => enc.encode(s)
export const bytesToUtf8 = (b: Uint8Array): string => dec.decode(b)
export const stringToHex = (s: string): Hex => bytesToHex(utf8ToBytes(s))
export const hexToString = (h: Hex): string => bytesToUtf8(hexToBytes(h))

export function toBytes(value: string | Uint8Array | number | bigint | boolean): Uint8Array {
  if (value instanceof Uint8Array) return value
  if (typeof value === 'string') return isHex(value) ? hexToBytes(value) : utf8ToBytes(value)
  if (typeof value === 'boolean') return new Uint8Array([value ? 1 : 0])
  return hexToBytes(numberToHex(value))
}

export function numberToHex(value: number | bigint, opts: { size?: number; signed?: boolean } = {}): Hex {
  let v = BigInt(value)
  const { size, signed } = opts
  if (size) {
    const bits = BigInt(size * 8)
    const max = signed ? (1n << (bits - 1n)) - 1n : (1n << bits) - 1n
    const min = signed ? -(1n << (bits - 1n)) : 0n
    if (v > max || v < min) throw new Error(`Number ${value} out of range for ${size} bytes`)
    if (v < 0n) v = (1n << bits) + v
    return ('0x' + v.toString(16).padStart(size * 2, '0')) as Hex
  }
  if (v < 0n) throw new Error('Negative numbers need a size')
  return ('0x' + v.toString(16)) as Hex
}

export function toHex(value: string | Uint8Array | number | bigint | boolean, opts: { size?: number } = {}): Hex {
  if (typeof value === 'number' || typeof value === 'bigint') return numberToHex(value, opts)
  if (typeof value === 'boolean') return numberToHex(value ? 1 : 0, opts)
  const h = typeof value === 'string' ? (isHex(value) ? value : stringToHex(value)) : bytesToHex(value)
  return opts.size ? padHex(h, { size: opts.size, dir: 'right' }) : h
}

export function hexToBigInt(hex: Hex, { signed = false }: { signed?: boolean } = {}): bigint {
  if (hex === '0x') return 0n
  const v = BigInt(hex)
  if (!signed) return v
  const bits = BigInt((hex.length - 2) * 4)
  const max = (1n << (bits - 1n)) - 1n
  return v > max ? v - (1n << bits) : v
}

export const hexToNumber = (hex: Hex): number => Number(hexToBigInt(hex))

export function padHex(hex: Hex, { size = 32, dir = 'left' }: { size?: number; dir?: 'left' | 'right' } = {}): Hex {
  const h = hex.slice(2)
  if (h.length > size * 2) throw new Error(`Hex ${hex} exceeds ${size} bytes`)
  return ('0x' + (dir === 'left' ? h.padStart(size * 2, '0') : h.padEnd(size * 2, '0'))) as Hex
}

export function concat(parts: (Hex | Uint8Array)[]): Hex {
  return ('0x' + parts.map((p) => (typeof p === 'string' ? p.slice(2) : bytesToHex(p).slice(2))).join('')) as Hex
}

export function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

export const size = (v: Hex | Uint8Array): number => (typeof v === 'string' ? Math.ceil((v.length - 2) / 2) : v.length)

export function slice(hex: Hex, start = 0, end?: number): Hex {
  return ('0x' + hex.slice(2 + start * 2, end === undefined ? undefined : 2 + end * 2)) as Hex
}

export function trimHex(hex: Hex): Hex {
  const t = hex.slice(2).replace(/^0+/, '')
  return ('0x' + (t || '0')) as Hex
}

export function randomBytes(n = 32): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(n))
}
