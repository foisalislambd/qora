/**
 * Live interop test against the public Reown relay (wss://relay.walletconnect.org).
 * Runs only when REOWN_PROJECT_ID is set (never committed). Both sides are qora's own
 * implementation; the relay is Reown's production infrastructure.
 *   REOWN_PROJECT_ID=... pnpm test:live
 */
import { describe, expect, it } from 'vitest'
import { secp256k1 } from '@noble/curves/secp256k1.js'
import { bytesToHex, hashMessage, hexToBytes, publicKeyToAddress, stringToHex, verifyMessage } from '@qora/utils'
import { SignClient, memoryKV } from '@qora/walletconnect'

const projectId = process.env.REOWN_PROJECT_ID
const relayUrl = 'wss://relay.walletconnect.org'
const meta = (name: string) => ({ name, description: `qora live test ${name}`, url: 'https://github.com/foisalislambd/qora', icons: [] })

function personalSign(priv: Uint8Array, msgHex: `0x${string}`): `0x${string}` {
  const sig = secp256k1.sign(hexToBytes(hashMessage({ raw: msgHex })), priv, { prehash: false, format: 'recovered' })
  // noble 'recovered' = [recovery, r(32), s(32)] → Ethereum r||s||v
  const out = new Uint8Array(65)
  out.set(sig.subarray(1), 0)
  out[64] = sig[0]! + 27
  return bytesToHex(out)
}

describe.skipIf(!projectId)('live: qora dApp ↔ qora wallet over the Reown relay', () => {
  it('pairs, settles, signs a message, pings and disconnects', { timeout: 60_000 }, async () => {
    const priv = secp256k1.utils.randomSecretKey()
    const account = publicKeyToAddress(secp256k1.getPublicKey(priv, false))
    const dapp = await SignClient.init({ projectId, relayUrl, metadata: meta('dapp'), storage: memoryKV() })
    const wallet = await SignClient.init({ projectId, relayUrl, metadata: meta('wallet'), storage: memoryKV() })
    try {
      wallet.on('session_proposal', ({ id }) =>
        wallet.approve({ id, namespaces: { eip155: { chains: ['eip155:1'], accounts: [`eip155:1:${account}`], methods: ['personal_sign'], events: ['chainChanged', 'accountsChanged'] } } }))
      wallet.on('session_request', ({ id, topic, params }) => {
        const [msg] = params.request.params as [`0x${string}`]
        return wallet.respond({ topic, response: { id, result: personalSign(priv, msg) } })
      })
      const t0 = Date.now()
      const { uri, approval } = await dapp.connect({ requiredNamespaces: { eip155: { chains: ['eip155:1'], methods: ['personal_sign'], events: ['chainChanged', 'accountsChanged'] } } })
      await wallet.pair({ uri: uri! })
      const session = await approval()
      const tSettle = Date.now() - t0
      expect(session.namespaces.eip155!.accounts[0]).toBe(`eip155:1:${account}`)
      const message = `qora live test ${new Date().toISOString()}`
      const signature = await dapp.request<`0x${string}`>({ topic: session.topic, chainId: 'eip155:1', request: { method: 'personal_sign', params: [stringToHex(message), account] } })
      expect(verifyMessage({ address: account, message, signature })).toBe(true)
      await dapp.ping({ topic: session.topic })
      await dapp.disconnect({ topic: session.topic })
      console.log(`[live] settled in ${tSettle} ms, total ${Date.now() - t0} ms, signature verified for ${account}`)
    } finally {
      await dapp.destroy()
      await wallet.destroy()
    }
  })
})
