import { keccak_256 } from '@noble/hashes/sha3.js'
import { type Hex, bytesToHex, concatBytes, toBytes, utf8ToBytes } from './hex.js'

/** keccak256 of bytes, hex or utf8 string. Returns hex by default. */
export function keccak256(value: Hex | Uint8Array): Hex
export function keccak256(value: Hex | Uint8Array, to: 'bytes'): Uint8Array
export function keccak256(value: Hex | Uint8Array, to: 'hex' | 'bytes' = 'hex'): Hex | Uint8Array {
  const out = keccak_256(toBytes(value))
  return to === 'bytes' ? out : bytesToHex(out)
}

/** keccak256 of a utf8 string (e.g. function/event signatures). */
export const id = (text: string): Hex => keccak256(utf8ToBytes(text))

/** EIP-191 personal_sign hash. */
export function hashMessage(message: string | { raw: Hex | Uint8Array }): Hex {
  const bytes = typeof message === 'string' ? utf8ToBytes(message) : toBytes(message.raw)
  return keccak256(concatBytes(utf8ToBytes(`\x19Ethereum Signed Message:\n${bytes.length}`), bytes))
}
