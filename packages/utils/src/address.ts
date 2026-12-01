import { keccak_256 } from '@noble/hashes/sha3.js'
import { type Hex, utf8ToBytes } from './hex.js'

export type Address = `0x${string}`

const RE = /^0x[0-9a-fA-F]{40}$/

/** EIP-55 mixed-case checksum. Throws on invalid input. */
export function getAddress(address: string): Address {
  if (!RE.test(address)) throw new Error(`Invalid address: ${address}`)
  const lower = address.slice(2).toLowerCase()
  const hash = keccak_256(utf8ToBytes(lower))
  let out = '0x'
  for (let i = 0; i < 40; i++) {
    const nibble = (hash[i >> 1]! >> (i % 2 ? 0 : 4)) & 0xf
    out += nibble >= 8 ? lower[i]!.toUpperCase() : lower[i]
  }
  return out as Address
}

/** Valid if all-lower, all-upper, or correctly checksummed (strict). */
export function isAddress(address: unknown, { strict = true }: { strict?: boolean } = {}): address is Address {
  if (typeof address !== 'string' || !RE.test(address)) return false
  const body = address.slice(2)
  if (!strict || body === body.toLowerCase() || body === body.toUpperCase()) return true
  return getAddress(address) === address
}

export const isAddressEqual = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

export const shortenAddress = (a: string, chars = 4): string =>
  a.length <= 2 + chars * 2 ? a : `${a.slice(0, 2 + chars)}…${a.slice(-chars)}`

export const zeroAddress = '0x0000000000000000000000000000000000000000' as Address
export type { Hex }
