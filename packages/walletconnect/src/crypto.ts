import { x25519 } from '@noble/curves/ed25519.js'
import { chacha20poly1305 } from '@noble/ciphers/chacha.js'
import { hkdf } from '@noble/hashes/hkdf.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { concat, fromBase64, fromHex, fromUtf8, toBase64, toHex, utf8 } from './encoding.js'

/** Envelope type 0: symmetric; type 1: carries the sender's X25519 public key; type 2: unencrypted (link mode). */
export const TYPE_0 = 0
export const TYPE_1 = 1
export const TYPE_2 = 2
const KEY = 32
const IV = 12

export const randomBytes = (n: number): Uint8Array => globalThis.crypto.getRandomValues(new Uint8Array(n))

export interface KeyPair {
  privateKey: string
  publicKey: string
}

/** X25519 key pair as hex strings. */
export function generateKeyPair(): KeyPair {
  const priv = x25519.utils.randomSecretKey()
  return { privateKey: toHex(priv), publicKey: toHex(x25519.getPublicKey(priv)) }
}

export const generateRandomBytes32 = (): string => toHex(randomBytes(KEY))

/** symKey = HKDF-SHA256(X25519(selfPriv, peerPub)), 32 bytes, no salt/info (per WC spec & reference impl). */
export function deriveSymKey(privateKeyA: string, publicKeyB: string): string {
  const shared = x25519.getSharedSecret(fromHex(privateKeyA), fromHex(publicKeyB))
  return toHex(hkdf(sha256, shared, undefined, undefined, KEY))
}

/** Topic for a symmetric key: sha256(symKey) as hex. */
export const hashKey = (keyHex: string): string => toHex(sha256(fromHex(keyHex)))
export const hashMessage = (message: string): string => toHex(sha256(utf8(message)))

export interface EncryptParams {
  message: string
  symKey: string
  type?: number
  iv?: string
  senderPublicKey?: string
  /** Use base64url (Link Mode) instead of standard base64. */
  url?: boolean
}

export function serialize(p: { type: number; sealed: Uint8Array; iv: Uint8Array; senderPublicKey?: Uint8Array; url?: boolean }): string {
  if (p.type === TYPE_1) {
    if (!p.senderPublicKey) throw new Error('Missing sender public key for type 1 envelope')
    return toBase64(concat(new Uint8Array([TYPE_1]), p.senderPublicKey, p.iv, p.sealed), p.url)
  }
  return toBase64(concat(new Uint8Array([p.type]), p.iv, p.sealed), p.url)
}

export function deserialize(encoded: string): { type: number; sealed: Uint8Array; iv: Uint8Array; senderPublicKey?: Uint8Array } {
  const bytes = fromBase64(encoded)
  const type = bytes[0]!
  if (type === TYPE_1) {
    return { type, senderPublicKey: bytes.subarray(1, 1 + KEY), iv: bytes.subarray(1 + KEY, 1 + KEY + IV), sealed: bytes.subarray(1 + KEY + IV) }
  }
  return { type, iv: bytes.subarray(1, 1 + IV), sealed: bytes.subarray(1 + IV) }
}

/** Seal a JSON-RPC payload into a base64 typed envelope (ChaCha20-Poly1305). */
export function encrypt({ message, symKey, type = TYPE_0, iv, senderPublicKey, url }: EncryptParams): string {
  const nonce = iv ? fromHex(iv) : randomBytes(IV)
  const sealed = chacha20poly1305(fromHex(symKey), nonce).encrypt(utf8(message))
  return serialize({ type, sealed, iv: nonce, senderPublicKey: senderPublicKey ? fromHex(senderPublicKey) : undefined, url })
}

export function decrypt({ encoded, symKey }: { encoded: string; symKey: string }): string {
  const { sealed, iv } = deserialize(encoded)
  return fromUtf8(chacha20poly1305(fromHex(symKey), iv).decrypt(sealed))
}

/** Type 2 (unencrypted) envelopes used by Link Mode. */
export const encodeTypeTwo = (message: string): string => toBase64(concat(new Uint8Array([TYPE_2]), utf8(message)), true)
export const decodeTypeTwo = (encoded: string): string => fromUtf8(fromBase64(encoded).subarray(1))

export function envelopeType(encoded: string): number {
  return fromBase64(encoded)[0]!
}
