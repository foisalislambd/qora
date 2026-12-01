import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { secp256k1 } from '@noble/curves/secp256k1.js'
import { p256 } from '@noble/curves/nist.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, hashMessage, hexToBytes, publicKeyToAddress } from '@qora/utils'
import { createRelayServer } from '@qora/relay'
import {
  SignClient,
  VerifyClient,
  buildAuthObject,
  formatAuthMessage,
  memoryKV,
  populateAuthPayload,
  toBase64,
  utf8,
  verifyCacao,
  decodeRecap,
  getRecapFromResources,
  type Cacao,
} from '@qora/walletconnect'

let relay: ReturnType<typeof createRelayServer>
let relayUrl: string
beforeAll(async () => {
  relay = createRelayServer({ requireAuth: true })
  relayUrl = `ws://127.0.0.1:${(await relay.listen(0, '127.0.0.1')).port}`
})
afterAll(() => relay.close())

const priv = secp256k1.utils.randomSecretKey()
const ACCOUNT = publicKeyToAddress(secp256k1.getPublicKey(priv, false))
function sign(message: string): `0x${string}` {
  const sig = secp256k1.sign(hexToBytes(hashMessage(message)), priv, { prehash: false, format: 'recovered' })
  const out = new Uint8Array(65)
  out.set(sig.subarray(1))
  out[64] = sig[0]! + 27
  return bytesToHex(out)
}
const meta = (name: string, extra = {}) => ({ name, description: name, url: `https://${name}.test`, icons: [], ...extra })

function walletAutoAuth(wallet: SignClient) {
  wallet.on('session_authenticate', async ({ id, params }) => {
    const payload = populateAuthPayload({
      authPayload: params.authPayload,
      chains: ['eip155:1', 'eip155:137'],
      methods: ['personal_sign', 'eth_sendTransaction'],
    })
    const auths: Cacao[] = payload.chains.map((chain) => {
      const iss = `did:pkh:${chain}:${ACCOUNT}`
      return buildAuthObject(payload, { t: 'eip191', s: sign(formatAuthMessage(payload, iss)) }, iss)
    })
    await wallet.approveSessionAuthenticate({ id, auths })
  })
  wallet.on('session_request', ({ id, topic, params }) => wallet.respond({ topic, response: { id, result: sign(String(params.request.params)) } }))
}

describe('wc_sessionAuthenticate (one-click auth / SIWE + ReCaps)', () => {
  it('authenticates, verifies CACAOs and creates a session with ReCap methods', async () => {
    const dapp = await SignClient.init({ relayUrl, metadata: meta('dapp'), storage: memoryKV() })
    const wallet = await SignClient.init({ relayUrl, metadata: meta('wallet'), storage: memoryKV() })
    walletAutoAuth(wallet)
    const { uri, response } = await dapp.authenticate({
      chains: ['eip155:1', 'eip155:137', 'eip155:10'],
      domain: 'dapp.test',
      uri: 'https://dapp.test/login',
      nonce: 'n0nce123',
      statement: 'Sign in to dapp',
      methods: ['personal_sign', 'eth_sendTransaction', 'eth_signTypedData_v4'],
    })
    expect(uri).toContain('methods=wc_sessionAuthenticate')
    await wallet.pair({ uri })
    const { auths, session } = await response()
    expect(auths).toHaveLength(2)
    expect(auths![0]!.p.iss).toBe(`did:pkh:eip155:1:${ACCOUNT}`)
    const msg = formatAuthMessage(auths![0]!.p, auths![0]!.p.iss)
    expect(msg).toContain(
      "I further authorize the stated URI to perform the following actions on my behalf: (1) 'request': 'eth_sendTransaction', 'personal_sign' for 'eip155'.",
    )
    expect(msg).toContain('Chain ID: 1')
    expect(session!.namespaces.eip155!.methods.sort()).toEqual(['eth_sendTransaction', 'personal_sign'])
    expect(session!.namespaces.eip155!.accounts).toContain(`eip155:137:${ACCOUNT}`)
    // The resulting session is fully usable.
    const sig = await dapp.request<string>({ topic: session!.topic, chainId: 'eip155:1', request: { method: 'personal_sign', params: ['hello'] } })
    expect(sig).toMatch(/^0x[0-9a-f]{130}$/)
    await Promise.all([dapp.destroy(), wallet.destroy()])
  })

  it('falls back to a regular session proposal when the wallet lacks one-click auth', async () => {
    const dapp = await SignClient.init({ relayUrl, metadata: meta('dapp'), storage: memoryKV() })
    const wallet = await SignClient.init({ relayUrl, metadata: meta('wallet'), storage: memoryKV() })
    wallet.on('session_proposal', ({ id, params }) =>
      wallet.approve({
        id,
        namespaces: { eip155: { chains: ['eip155:1'], accounts: [`eip155:1:${ACCOUNT}`], methods: params.optionalNamespaces!.eip155!.methods, events: [] } },
      }),
    )
    const { uri, response } = await dapp.authenticate({ chains: ['eip155:1'], domain: 'dapp.test', uri: 'https://dapp.test', nonce: 'abcdef12' })
    await wallet.pair({ uri })
    const { auths, session } = await response()
    expect(auths).toBeUndefined()
    expect(session!.namespaces.eip155!.methods).toContain('personal_sign')
    await Promise.all([dapp.destroy(), wallet.destroy()])
  })

  it('rejects forged / mismatched CACAOs', async () => {
    const payload = { domain: 'a.test', aud: 'https://a.test', version: '1', nonce: 'x1y2z3w4', iat: new Date().toISOString(), chains: ['eip155:1'] }
    const iss = `did:pkh:eip155:1:${ACCOUNT}`
    const good = buildAuthObject(payload, { t: 'eip191', s: sign(formatAuthMessage(payload, iss)) }, iss)
    expect(await verifyCacao({ cacao: good })).toBe(true)
    expect(await verifyCacao({ cacao: { ...good, p: { ...good.p, nonce: 'tampered' } } })).toBe(false)
    expect(await verifyCacao({ cacao: { ...good, p: { ...good.p, statement: 'a\nURI: https://evil' } } })).toBe(false)
  })

  it('wallet rejection propagates to the dApp', async () => {
    const dapp = await SignClient.init({ relayUrl, metadata: meta('dapp'), storage: memoryKV() })
    const wallet = await SignClient.init({ relayUrl, metadata: meta('wallet'), storage: memoryKV() })
    wallet.on('session_authenticate', ({ id }) => wallet.rejectSessionAuthenticate({ id }))
    const { uri, response } = await dapp.authenticate({ chains: ['eip155:1'], domain: 'dapp.test', uri: 'https://dapp.test', nonce: 'abcdef12' })
    await wallet.pair({ uri })
    await expect(response()).rejects.toMatchObject({ code: 5000 })
    await Promise.all([dapp.destroy(), wallet.destroy()])
  })
})

describe('Link Mode', () => {
  it('runs one-click auth and requests over universal links (no relay hop for messages)', async () => {
    const toWallet: string[] = []
    const toDapp: string[] = []
    const dapp = await SignClient.init({
      relayUrl,
      storage: memoryKV(),
      metadata: meta('dapp', { redirect: { universal: 'https://dapp.test/app', linkMode: true } }),
      linkMode: { openUrl: (u) => void toWallet.push(u) },
    })
    const wallet = await SignClient.init({
      relayUrl,
      storage: memoryKV(),
      metadata: meta('wallet', { redirect: { universal: 'https://wallet.test/wc', linkMode: true } }),
      linkMode: { openUrl: (u) => void toDapp.push(u) },
    })
    walletAutoAuth(wallet)
    const { uri, response } = await dapp.authenticate(
      { chains: ['eip155:1'], domain: 'dapp.test', uri: 'https://dapp.test', nonce: 'linkmode1', methods: ['personal_sign'] },
      'https://wallet.test/wc',
    )
    expect(uri.startsWith('https://wallet.test/wc?wc_ev=')).toBe(true)
    // OS opens the wallet with the link → wallet answers via the dApp's universal link.
    expect(await wallet.dispatchEnvelope(uri)).toBe(true)
    await new Promise((r) => setTimeout(r, 50))
    expect(toDapp[0]).toMatch(/^https:\/\/dapp\.test\/app\?wc_ev=[A-Za-z0-9_-]+&topic=[0-9a-f]{64}$/)
    await dapp.dispatchEnvelope(toDapp.shift()!)
    const { session } = await response()
    expect(session!.transportType).toBe('link_mode')
    const pending = dapp.request<string>({ topic: session!.topic, chainId: 'eip155:1', request: { method: 'personal_sign', params: ['hi'] } })
    await new Promise((r) => setTimeout(r, 50))
    expect(toWallet).toHaveLength(1)
    await wallet.dispatchEnvelope(toWallet.shift()!)
    await new Promise((r) => setTimeout(r, 50))
    await dapp.dispatchEnvelope(toDapp.shift()!)
    expect(await pending).toMatch(/^0x/)
    await Promise.all([dapp.destroy(), wallet.destroy()])
  })
})

describe('Verify API', () => {
  const sk = p256.utils.randomSecretKey()
  const pub = p256.getPublicKey(sk, false)
  const jwk = { kty: 'EC', crv: 'P-256', x: toBase64(pub.subarray(1, 33), true), y: toBase64(pub.subarray(33), true) }
  const b64 = (o: object) => toBase64(utf8(JSON.stringify(o)), true)
  const attest = (payload: object) => {
    const input = `${b64({ alg: 'ES256', typ: 'JWT' })}.${b64(payload)}`
    return `${input}.${toBase64(p256.sign(sha256(utf8(input)), sk, { prehash: false }), true)}`
  }

  it('validates ES256 attestations and builds a VerifyContext', async () => {
    const v = new VerifyClient({ publicKey: jwk })
    const exp = Math.floor(Date.now() / 1000) + 60
    const ok = attest({ exp, id: 'abc', origin: 'https://dapp.test', isScam: false, isVerified: true })
    expect((await v.context({ attestation: ok, encryptedId: 'abc', metadataUrl: 'https://dapp.test/x' })).verified.validation).toBe('VALID')
    expect((await v.context({ attestation: ok, encryptedId: 'abc', metadataUrl: 'https://phish.test' })).verified.validation).toBe('INVALID')
    expect((await v.context({ attestation: ok, encryptedId: 'other', metadataUrl: 'https://dapp.test' })).verified.validation).toBe('UNKNOWN')
    const forged = ok.slice(0, -4) + (ok.endsWith('AAAA') ? 'BBBB' : 'AAAA')
    expect(
      (
        await new VerifyClient({
          publicKey: jwk,
          fetch: (async () => {
            throw new Error('offline')
          }) as any,
        }).context({ attestation: forged, encryptedId: 'abc', metadataUrl: 'https://dapp.test' })
      ).verified.validation,
    ).toBe('UNKNOWN')
    expect((await v.context({ attestation: ok, linkMode: true })).verified.validation).toBe('UNKNOWN')
  })

  it('wallet gets verifyContext on proposals; attestation travels through the relay', async () => {
    const exp = Math.floor(Date.now() / 1000) + 60
    const dappVerify = new VerifyClient({ publicKey: jwk })
    // Simulate the browser-side registration (iframe) with a signed attestation for the message id.
    dappVerify.register = async ({ id }) => attest({ exp, id, origin: 'https://dapp.test', isScam: false, isVerified: true })
    const dapp = await SignClient.init({ relayUrl, metadata: meta('dapp'), storage: memoryKV(), verify: dappVerify })
    const wallet = await SignClient.init({ relayUrl, metadata: meta('wallet'), storage: memoryKV(), verify: new VerifyClient({ publicKey: jwk }) })
    const ctx = new Promise<string>((r) => wallet.on('session_proposal', ({ verifyContext }) => r(verifyContext.verified.validation)))
    const { uri } = await dapp.connect({ optionalNamespaces: { eip155: { chains: ['eip155:1'], methods: ['personal_sign'], events: [] } } })
    await wallet.pair({ uri: uri! })
    expect(await ctx).toBe('VALID')
    await Promise.all([dapp.destroy(), wallet.destroy()])
  })
})

describe('ReCaps', () => {
  it('populateAuthPayload narrows chains and methods', () => {
    const recap = 'urn:recap:' + btoa(JSON.stringify({ att: { eip155: { 'request/eth_sign': [{}], 'request/personal_sign': [{}] } } })).replace(/=/g, '')
    const out = populateAuthPayload({
      authPayload: { chains: ['eip155:1', 'eip155:5'], domain: 'd', aud: 'https://d', version: '1', nonce: 'nnnnnnnn', iat: 'now', resources: [recap] },
      chains: ['eip155:1'],
      methods: ['personal_sign'],
    })
    expect(out.chains).toEqual(['eip155:1'])
    expect(decodeRecap(getRecapFromResources(out.resources)!).att.eip155).toEqual({ 'request/personal_sign': [{ chains: ['eip155:1'] }] })
  })
})
