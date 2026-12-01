import { secp256k1 } from '@noble/curves/secp256k1.js'
import { type Address, getAddress, isAddressEqual } from './address.js'
import { hashMessage, keccak256 } from './hash.js'
import { type Hex, bytesToHex, hexToBytes } from './hex.js'
import { type TypedData, hashTypedData } from './eip712.js'

/** Convert a public key (compressed or uncompressed) to an address. */
export function publicKeyToAddress(publicKey: Hex | Uint8Array): Address {
  const pk = typeof publicKey === 'string' ? hexToBytes(publicKey) : publicKey
  const raw = secp256k1.Point.fromBytes(pk).toBytes(false)
  return getAddress(bytesToHex(keccak256(raw.subarray(1), 'bytes').subarray(12)))
}

/** Recover the signer address from a 65-byte r‖s‖v signature over a 32-byte hash. */
export function recoverAddress({ hash, signature }: { hash: Hex; signature: Hex }): Address {
  const sig = hexToBytes(signature)
  if (sig.length !== 65) throw new Error('Signature must be 65 bytes')
  let v = sig[64]!
  if (v >= 27) v -= 27
  const recovered = new Uint8Array(65)
  recovered[0] = v
  recovered.set(sig.subarray(0, 64), 1)
  const pub = secp256k1.recoverPublicKey(recovered, hexToBytes(hash), { prehash: false })
  return publicKeyToAddress(pub)
}

export const recoverMessageAddress = (p: { message: string | { raw: Hex }; signature: Hex }): Address =>
  recoverAddress({ hash: hashMessage(p.message), signature: p.signature })

export const recoverTypedDataAddress = (p: TypedData & { signature: Hex }): Address =>
  recoverAddress({ hash: hashTypedData(p), signature: p.signature })

/** Verify an EOA personal_sign signature (for smart accounts use ERC-1271 via readContract). */
export function verifyMessage(p: { address: string; message: string | { raw: Hex }; signature: Hex }): boolean {
  try {
    return isAddressEqual(recoverMessageAddress(p), p.address)
  } catch {
    return false
  }
}

export function verifyTypedData(p: TypedData & { address: string; signature: Hex }): boolean {
  try {
    return isAddressEqual(recoverTypedDataAddress(p), p.address)
  } catch {
    return false
  }
}
