/** EIP-7702 helpers: set-code authorizations and delegation detection. */
import { type Address, getAddress } from './address.js'
import { keccak256 } from './hash.js'
import { type Hex, concat, hexToBigInt } from './hex.js'
import { intToRlpBytes, toRlp } from './rlp.js'
import { recoverAddress } from './signature.js'

export interface Authorization {
  /** 0 = valid on any chain. */
  chainId: number
  /** Contract to delegate to (`0x0…0` clears the delegation). */
  address: Address
  /** The authority's account nonce at inclusion time (+1 if it also sends the tx). */
  nonce: number | bigint
}
export interface SignedAuthorization extends Authorization {
  r: Hex
  s: Hex
  yParity: 0 | 1
}

const MAGIC = '0x05'
/** `0xef0100 ‖ address` — the delegation designator a 7702 account's code is set to. */
export const DELEGATION_PREFIX = '0xef0100'

/** keccak256(0x05 ‖ rlp([chain_id, address, nonce])) — the digest an EOA signs. */
export function hashAuthorization(a: Authorization): Hex {
  return keccak256(concat([MAGIC, toRlp([intToRlpBytes(a.chainId), a.address, intToRlpBytes(a.nonce)])]))
}

export function recoverAuthorizationAddress(a: SignedAuthorization): Address {
  const sig = `0x${a.r.slice(2).padStart(64, '0')}${a.s.slice(2).padStart(64, '0')}${(27 + a.yParity).toString(16)}` as Hex
  return recoverAddress({ hash: hashAuthorization(a), signature: sig })
}

export function verifyAuthorization(p: { authorization: SignedAuthorization; address: Address }): boolean {
  try {
    return recoverAuthorizationAddress(p.authorization).toLowerCase() === p.address.toLowerCase()
  } catch {
    return false
  }
}

/** RLP-ready tuple list for a type-4 transaction's `authorization_list`. */
export const toRlpAuthorizationList = (list: SignedAuthorization[]) =>
  list.map((a) => [
    intToRlpBytes(a.chainId),
    a.address,
    intToRlpBytes(a.nonce),
    intToRlpBytes(a.yParity),
    intToRlpBytes(hexToBigInt(a.r)),
    intToRlpBytes(hexToBigInt(a.s)),
  ])

/** JSON-RPC shape (`eth_sendTransaction` / bundlers): hex quantities. */
export const formatAuthorization = (a: SignedAuthorization) => ({
  chainId: `0x${a.chainId.toString(16)}`,
  address: a.address,
  nonce: `0x${BigInt(a.nonce).toString(16)}`,
  yParity: `0x${a.yParity.toString(16)}`,
  r: a.r,
  s: a.s,
})

/** Returns the delegate if `code` is an EIP-7702 delegation designator, else null. */
export function getDelegation(code: Hex | undefined | null): Address | null {
  if (!code || code.length !== 48 || !code.toLowerCase().startsWith(DELEGATION_PREFIX)) return null
  return getAddress(`0x${code.slice(8)}`)
}

export const isDelegated = (code: Hex | undefined | null): boolean => getDelegation(code) !== null
