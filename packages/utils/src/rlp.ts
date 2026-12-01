import { type Hex, bytesToHex, concatBytes, hexToBytes } from './hex.js'

export type RlpInput = Hex | Uint8Array | RlpInput[]

function encodeLength(len: number, offset: number): Uint8Array {
  if (len < 56) return new Uint8Array([offset + len])
  const bytes: number[] = []
  for (let n = len; n > 0; n = Math.floor(n / 256)) bytes.unshift(n & 0xff)
  return new Uint8Array([offset + 55 + bytes.length, ...bytes])
}

function enc(v: RlpInput): Uint8Array {
  if (Array.isArray(v)) {
    const body = concatBytes(...v.map(enc))
    return concatBytes(encodeLength(body.length, 0xc0), body)
  }
  const b = typeof v === 'string' ? hexToBytes(v) : v
  if (b.length === 1 && b[0]! < 0x80) return b
  return concatBytes(encodeLength(b.length, 0x80), b)
}

/** Recursive Length Prefix encoding (Ethereum yellow paper, appendix B). */
export function toRlp(value: RlpInput): Hex {
  return bytesToHex(enc(value))
}

export type RlpOutput = Hex | RlpOutput[]

/** Decode RLP bytes into nested hex strings / arrays. */
export function fromRlp(data: Hex | Uint8Array): RlpOutput {
  const b = typeof data === 'string' ? hexToBytes(data) : data
  const [out, end] = dec(b, 0)
  if (end !== b.length) throw new Error('RLP: trailing bytes')
  return out
}

function readLen(b: Uint8Array, pos: number, n: number): number {
  let len = 0
  for (let i = 0; i < n; i++) len = len * 256 + b[pos + i]!
  return len
}

function dec(b: Uint8Array, pos: number): [RlpOutput, number] {
  const p = b[pos]
  if (p === undefined) throw new Error('RLP: unexpected end')
  if (p < 0x80) return [bytesToHex(b.subarray(pos, pos + 1)), pos + 1]
  if (p < 0xb8) return [bytesToHex(b.subarray(pos + 1, pos + 1 + p - 0x80)), pos + 1 + p - 0x80]
  if (p < 0xc0) {
    const ll = p - 0xb7
    const len = readLen(b, pos + 1, ll)
    return [bytesToHex(b.subarray(pos + 1 + ll, pos + 1 + ll + len)), pos + 1 + ll + len]
  }
  let start: number
  let end: number
  if (p < 0xf8) {
    start = pos + 1
    end = start + p - 0xc0
  } else {
    const ll = p - 0xf7
    start = pos + 1 + ll
    end = start + readLen(b, pos + 1, ll)
  }
  const items: RlpOutput[] = []
  for (let i = start; i < end; ) {
    const [v, next] = dec(b, i)
    items.push(v)
    i = next
  }
  return [items, end]
}

/** Minimal big-endian bytes for an integer (RLP canonical: 0 → empty). */
export function intToRlpBytes(n: number | bigint): Uint8Array {
  let x = BigInt(n)
  if (x < 0n) throw new Error('RLP: negative integer')
  const out: number[] = []
  while (x > 0n) {
    out.unshift(Number(x & 0xffn))
    x >>= 8n
  }
  return new Uint8Array(out)
}
