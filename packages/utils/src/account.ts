import { secp256k1 } from '@noble/curves/secp256k1.js'
import type { Address } from './address.js'
import { hashMessage } from './hash.js'
import { type Hex, bytesToHex, hexToBytes } from './hex.js'
import { type TypedData, hashTypedData } from './eip712.js'
import { publicKeyToAddress } from './signature.js'
import { type Authorization, type SignedAuthorization, hashAuthorization } from './authorization.js'

export interface Signature {
  r: Hex
  s: Hex
  yParity: 0 | 1
  /** 27/28 */
  v: bigint
}

/** Sign a 32-byte hash (RFC 6979 deterministic, low-s). */
export function signHash(hash: Hex, privateKey: Hex): Signature {
  const sig = secp256k1.sign(hexToBytes(hash), hexToBytes(privateKey), { prehash: false, format: 'recovered' })
  const yParity = sig[0] as 0 | 1
  return { r: bytesToHex(sig.subarray(1, 33)), s: bytesToHex(sig.subarray(33, 65)), yParity, v: BigInt(27 + yParity) }
}

/** r‖s‖v (65 bytes) serialisation. */
export const serializeSignature = (s: Pick<Signature, 'r' | 's' | 'yParity'>): Hex =>
  `0x${s.r.slice(2).padStart(64, '0')}${s.s.slice(2).padStart(64, '0')}${(27 + s.yParity).toString(16)}` as Hex

/** A local signer (private key held in memory). For server scripts, tests, session keys and smart-account owners. */
export interface LocalAccount {
  type: 'local'
  address: Address
  publicKey: Hex
  signHash(hash: Hex): Promise<Hex>
  signMessage(p: { message: string | { raw: Hex | Uint8Array } }): Promise<Hex>
  signTypedData(td: TypedData): Promise<Hex>
  /** EIP-7702 authorization signature. */
  signAuthorization(a: Authorization): Promise<SignedAuthorization>
}

export function generatePrivateKey(): Hex {
  return bytesToHex(secp256k1.utils.randomSecretKey())
}

export function privateKeyToAccount(privateKey: Hex): LocalAccount {
  const pub = secp256k1.getPublicKey(hexToBytes(privateKey), false)
  const address = publicKeyToAddress(pub)
  const sign = (h: Hex) => serializeSignature(signHash(h, privateKey))
  return {
    type: 'local',
    address,
    publicKey: bytesToHex(pub),
    signHash: async (h) => sign(h),
    signMessage: async ({ message }) => sign(hashMessage(message)),
    signTypedData: async (td) => sign(hashTypedData(td)),
    async signAuthorization(a) {
      const s = signHash(hashAuthorization(a), privateKey)
      return { ...a, r: s.r, s: s.s, yParity: s.yParity }
    },
  }
}

