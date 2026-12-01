import { ed25519 } from '@noble/curves/ed25519.js'
import { concat, fromBase58, fromBase64, fromHex, fromUtf8, toBase58, toBase64, toHex, utf8 } from './encoding.js'
import { randomBytes } from './crypto.js'

const MULTICODEC_ED25519 = new Uint8Array([0xed, 0x01])
const DID_PREFIX = 'did:key:z'

/** Encode an Ed25519 public key as a did:key (multicodec 0xed01 + base58btc). */
export const encodeIss = (publicKey: Uint8Array): string => DID_PREFIX + toBase58(concat(MULTICODEC_ED25519, publicKey))

export function decodeIss(iss: string): Uint8Array {
  if (!iss.startsWith(DID_PREFIX)) throw new Error(`Issuer must be a did:key, got ${iss}`)
  const raw = fromBase58(iss.slice(DID_PREFIX.length))
  if (raw[0] !== 0xed || raw[1] !== 0x01) throw new Error('did:key is not Ed25519')
  return raw.subarray(2)
}

export interface JwtPayload {
  iss: string
  sub: string
  aud: string
  iat: number
  exp: number
  act?: string
  [k: string]: unknown
}

const b64json = (o: object) => toBase64(utf8(JSON.stringify(o)), true)

export function encodeJwt(payload: JwtPayload, signature: Uint8Array): string {
  return [b64json({ alg: 'EdDSA', typ: 'JWT' }), b64json(payload), toBase64(signature, true)].join('.')
}

export function decodeJwt(jwt: string): { header: Record<string, unknown>; payload: JwtPayload; signature: Uint8Array; data: Uint8Array } {
  const [h, p, s] = jwt.split('.')
  if (!h || !p || !s) throw new Error('Malformed JWT')
  return {
    header: JSON.parse(fromUtf8(fromBase64(h))),
    payload: JSON.parse(fromUtf8(fromBase64(p))),
    signature: fromBase64(s),
    data: utf8(`${h}.${p}`),
  }
}

export interface Ed25519KeyPair {
  secretKey: Uint8Array
  publicKey: Uint8Array
}

export function generateEd25519KeyPair(seed: Uint8Array = randomBytes(32)): Ed25519KeyPair {
  return { secretKey: seed, publicKey: ed25519.getPublicKey(seed) }
}

/** Relay client auth JWT (did-jwt, EdDSA). `aud` is the relay URL, `sub` a random nonce. */
export function signRelayJwt(p: { keyPair: Ed25519KeyPair; aud: string; sub?: string; ttl?: number; iat?: number }): string {
  const iat = p.iat ?? Math.floor(Date.now() / 1000)
  const payload: JwtPayload = {
    iss: encodeIss(p.keyPair.publicKey),
    sub: p.sub ?? toHex(randomBytes(32)),
    aud: p.aud,
    iat,
    exp: iat + (p.ttl ?? 86400),
    act: 'client_auth',
  }
  const data = utf8(`${b64json({ alg: 'EdDSA', typ: 'JWT' })}.${b64json(payload)}`)
  return encodeJwt(payload, ed25519.sign(data, p.keyPair.secretKey))
}

/** Verify a relay JWT: signature against the did:key issuer, alg, and expiry. */
export function verifyRelayJwt(jwt: string, opts: { aud?: string; now?: number } = {}): JwtPayload {
  const { header, payload, signature, data } = decodeJwt(jwt)
  if (header.alg !== 'EdDSA') throw new Error('Unsupported JWT alg')
  const now = opts.now ?? Math.floor(Date.now() / 1000)
  if (payload.exp < now) throw new Error('JWT expired')
  if (opts.aud && payload.aud !== opts.aud) throw new Error('JWT audience mismatch')
  if (!ed25519.verify(signature, data, decodeIss(payload.iss))) throw new Error('Invalid JWT signature')
  return payload
}

export const ed25519FromHex = (seedHex: string): Ed25519KeyPair => generateEd25519KeyPair(fromHex(seedHex))
