import { describe, expect, it } from 'vitest'
import { createCipheriv, hkdfSync } from 'node:crypto'
import { x25519 } from '@noble/curves/ed25519.js'
import {
  deriveSymKey,
  encrypt,
  decrypt,
  deserialize,
  hashKey,
  generateKeyPair,
  TYPE_0,
  TYPE_1,
  fromHex,
  toHex,
  toBase64,
  fromBase64,
  toBase58,
  fromBase58,
  formatUri,
  parseUri,
  encodeIss,
  decodeIss,
  signRelayJwt,
  verifyRelayJwt,
  generateEd25519KeyPair,
  decodeJwt,
  formatDeepLink,
  parseAccountId,
  parseChainId,
  isConformingNamespaces,
  encodeTypeTwo,
  decodeTypeTwo,
  mergeNamespaces,
} from '@qora/walletconnect'

// RFC 7748 §6.1
const ALICE_PRIV = '77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a'
const ALICE_PUB = '8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a'
const BOB_PRIV = '5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb'
const BOB_PUB = 'de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f'
const SHARED = '4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742'

describe('crypto (known vectors)', () => {
  it('X25519 RFC 7748 vectors', () => {
    expect(toHex(x25519.getPublicKey(fromHex(ALICE_PRIV)))).toBe(ALICE_PUB)
    expect(toHex(x25519.getSharedSecret(fromHex(ALICE_PRIV), fromHex(BOB_PUB)))).toBe(SHARED)
  })
  it('deriveSymKey = HKDF-SHA256(shared, no salt, no info) — cross-checked with node:crypto', () => {
    const expected = Buffer.from(hkdfSync('sha256', fromHex(SHARED), new Uint8Array(0), new Uint8Array(0), 32)).toString('hex')
    expect(deriveSymKey(ALICE_PRIV, BOB_PUB)).toBe(expected)
    expect(deriveSymKey(BOB_PRIV, ALICE_PUB)).toBe(expected)
  })
  it('hashKey = sha256(symKey)', () => {
    // sha256 of 32 zero bytes
    expect(hashKey('00'.repeat(32))).toBe('66687aadf862bd776c8fc18b8e9f8e20089714856ee233b3902a591d0d5f2925')
  })
  it('type 0 envelope matches node:crypto ChaCha20-Poly1305', () => {
    const symKey = '0f'.repeat(32)
    const iv = '000102030405060708090a0b'
    const message = '{"id":1,"jsonrpc":"2.0","method":"wc_sessionPing","params":{}}'
    const enc = encrypt({ message, symKey, iv })
    const c = createCipheriv('chacha20-poly1305', fromHex(symKey), fromHex(iv), { authTagLength: 16 })
    const ct = Buffer.concat([c.update(message, 'utf8'), c.final(), c.getAuthTag()])
    expect(enc).toBe(toBase64(new Uint8Array([0, ...fromHex(iv), ...ct])))
    expect(decrypt({ encoded: enc, symKey })).toBe(message)
    expect(deserialize(enc).type).toBe(TYPE_0)
  })
  it('type 1 envelope carries sender public key', () => {
    const kp = generateKeyPair()
    const enc = encrypt({ message: 'hi', symKey: '11'.repeat(32), type: TYPE_1, senderPublicKey: kp.publicKey })
    const d = deserialize(enc)
    expect(d.type).toBe(TYPE_1)
    expect(toHex(d.senderPublicKey!)).toBe(kp.publicKey)
    expect(decrypt({ encoded: enc, symKey: '11'.repeat(32) })).toBe('hi')
  })
  it('rejects tampered ciphertext', () => {
    const enc = fromBase64(encrypt({ message: 'secret', symKey: '22'.repeat(32) }))
    enc[enc.length - 1]! ^= 1
    expect(() => decrypt({ encoded: toBase64(enc), symKey: '22'.repeat(32) })).toThrow()
  })
  it('type 2 (link mode) envelopes', () => expect(decodeTypeTwo(encodeTypeTwo('{"a":1}'))).toBe('{"a":1}'))
})

describe('encodings', () => {
  it('base64 matches Buffer', () => {
    for (const n of [0, 1, 2, 3, 31, 64]) {
      const b = new Uint8Array(n).map((_, i) => (i * 37) & 255)
      expect(toBase64(b)).toBe(Buffer.from(b).toString('base64'))
      expect(toBase64(b, true)).toBe(Buffer.from(b).toString('base64url'))
      expect(fromBase64(toBase64(b))).toEqual(b)
    }
  })
  it('base58btc vectors', () => {
    expect(toBase58(new TextEncoder().encode('Hello World!'))).toBe('2NEpo7TZRRrLZSi2U')
    expect(toBase58(fromHex('0000287fb4cd'))).toBe('11233QC4')
    expect(toHex(fromBase58('11233QC4'))).toBe('0000287fb4cd')
  })
})

describe('pairing URI', () => {
  const symKey = '587d5484ce2a2a6ee3ba1962fdd7e8588e06200c46823bd18fbd67def96ad303'
  const topic = '7f6e504bfad60b485450578e05678ed3e8e8c4751d3c6160be17160d63ec90f9'
  it('parses a reference-shaped URI', () => {
    const uri = `wc:${topic}@2?relay-protocol=irn&symKey=${symKey}&expiryTimestamp=1705669320&methods=wc_sessionPropose,wc_authRequest`
    expect(parseUri(uri)).toEqual({
      protocol: 'wc',
      topic,
      version: 2,
      symKey,
      relay: { protocol: 'irn' },
      expiryTimestamp: 1705669320,
      methods: ['wc_sessionPropose', 'wc_authRequest'],
    })
  })
  it('round-trips', () => {
    const uri = formatUri({ topic, symKey, relay: { protocol: 'irn' }, expiryTimestamp: 1 })
    expect(uri.startsWith(`wc:${topic}@2?`)).toBe(true)
    expect(parseUri(uri)).toMatchObject({ topic, symKey, expiryTimestamp: 1 })
  })
  it('rejects bad input', () => {
    expect(() => parseUri('wc:abc@1?relay-protocol=irn&symKey=' + symKey)).toThrow(/version/)
    expect(() => parseUri(`wc:${topic}@2?relay-protocol=irn`)).toThrow(/symKey/)
    expect(() => parseUri('https://example.com')).toThrow()
  })
  it('deep links', () => {
    const uri = `wc:${topic}@2?relay-protocol=irn&symKey=${symKey}`
    expect(formatDeepLink({ native: 'trust://' }, uri)).toBe(`trust://wc?uri=${encodeURIComponent(uri)}`)
    expect(formatDeepLink({ universal: 'https://metamask.app.link/' }, uri)).toBe(`https://metamask.app.link/wc?uri=${encodeURIComponent(uri)}`)
    expect(formatDeepLink({ native: 'rainbow:' }, uri, 'native')).toBe(`rainbow://wc?uri=${encodeURIComponent(uri)}`)
  })
})

describe('did:key + relay JWT', () => {
  it('RFC 8032 key → did:key round trip', () => {
    const kp = generateEd25519KeyPair(fromHex('9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60'))
    expect(toHex(kp.publicKey)).toBe('d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a')
    const did = encodeIss(kp.publicKey)
    expect(did.startsWith('did:key:z6Mk')).toBe(true)
    expect(toHex(decodeIss(did))).toBe(toHex(kp.publicKey))
  })
  it('signs and verifies', () => {
    const kp = generateEd25519KeyPair()
    const jwt = signRelayJwt({ keyPair: kp, aud: 'wss://relay.walletconnect.org', iat: 1_700_000_000 })
    const { header, payload } = decodeJwt(jwt)
    expect(header).toEqual({ alg: 'EdDSA', typ: 'JWT' })
    expect(payload).toMatchObject({
      aud: 'wss://relay.walletconnect.org',
      iat: 1_700_000_000,
      exp: 1_700_086_400,
      act: 'client_auth',
      iss: encodeIss(kp.publicKey),
    })
    expect(verifyRelayJwt(jwt, { now: 1_700_000_001 }).iss).toBe(encodeIss(kp.publicKey))
    const i = jwt.lastIndexOf('.') + 10
    const tampered = jwt.slice(0, i) + (jwt[i] === 'A' ? 'B' : 'A') + jwt.slice(i + 1)
    expect(() => verifyRelayJwt(tampered, { now: 1_700_000_001 })).toThrow()
    expect(() => verifyRelayJwt(jwt, { now: 1_800_000_000 })).toThrow(/expired/)
  })
})

describe('CAIP', () => {
  it('parses CAIP-2/10 and checks CAIP-25 conformance', () => {
    expect(parseChainId('eip155:1')).toEqual({ namespace: 'eip155', reference: '1' })
    expect(parseAccountId('eip155:137:0xab16a96D359eC26a11e2C2b3d8f8B8942d5Bfcdb')).toMatchObject({ reference: '137' })
    const required = { eip155: { chains: ['eip155:1'], methods: ['personal_sign'], events: ['chainChanged'] } }
    expect(
      isConformingNamespaces(required, {
        eip155: { accounts: ['eip155:1:0xabc'], methods: ['personal_sign', 'eth_sendTransaction'], events: ['chainChanged'] },
      }),
    ).toBe(true)
    expect(isConformingNamespaces(required, { eip155: { accounts: ['eip155:10:0xabc'], methods: ['personal_sign'], events: ['chainChanged'] } })).toBe(false)
    expect(mergeNamespaces(required, { eip155: { chains: ['eip155:10'], methods: ['eth_sign'], events: [] } }).eip155!.chains).toEqual([
      'eip155:1',
      'eip155:10',
    ])
  })
})
