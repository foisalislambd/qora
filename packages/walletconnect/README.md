# @qora/walletconnect

A from‑scratch implementation of the [WalletConnect v2](https://specs.walletconnect.com) protocol.

- `formatUri` / `parseUri` — `wc:{topic}@2?relay-protocol=irn&symKey=…&expiryTimestamp=…`
- `generateKeyPair`, `deriveSymKey` (X25519 → HKDF‑SHA256), `hashKey` (topic = sha256(symKey)), `encrypt` / `decrypt` (ChaCha20‑Poly1305 type 0/1 envelopes, type 2 for link mode)
- `signRelayJwt` / `verifyRelayJwt`, `encodeIss` (did:key, Ed25519)
- `RelayClient` — `irn_publish` / `irn_subscribe` / `irn_unsubscribe`, acks, reconnect with backoff, offline queue, re‑subscribe
- `SignClient` — dApp: `connect`, `request`, `ping`, `disconnect`; wallet: `pair`, `approve`, `reject`, `respond`, `update`, `extend`, `emitEvent`; events `session_proposal`, `session_request`, `session_event`, `session_update`, `session_delete`, …
- `EthereumProvider` — EIP‑1193 provider over a session (emits `display_uri`)
- CAIP‑2/10/25 helpers, SDK error codes, `formatDeepLink`

```ts
import { SignClient } from '@qora/walletconnect'
const client = await SignClient.init({ projectId, relayUrl: 'wss://relay.walletconnect.org', metadata })
const { uri, approval } = await client.connect({ optionalNamespaces: { eip155: { chains: ['eip155:1'], methods: ['personal_sign'], events: ['accountsChanged'] } } })
// show uri as QR …
const session = await approval()
await client.request({ topic: session.topic, chainId: 'eip155:1', request: { method: 'personal_sign', params: ['0x68656c6c6f', address] } })
```

## One-click auth (`wc_sessionAuthenticate`, SIWE + ReCaps)

```ts
const { uri, response } = await dapp.authenticate({
  chains: ['eip155:1', 'eip155:8453'],
  domain: location.host, uri: location.origin, nonce: crypto.randomUUID(),
  statement: 'Sign in to Example',
  methods: ['personal_sign', 'eth_sendTransaction'], // encoded as an EIP-5573 ReCap
})
const { auths, session } = await response() // CACAOs are verified (EIP-191, or EIP-1271 with `eip1271Call`)
```

If a wallet does not support one-click auth, it replies `WC_METHOD_UNSUPPORTED` or simply answers the fallback `wc_sessionPropose`. In both cases `response()` still resolves with a normal session.

Wallet side:

```ts
wallet.on('session_authenticate', async ({ id, params, verifyContext }) => {
  const payload = populateAuthPayload({ authPayload: params.authPayload, chains: ['eip155:1'], methods: ['personal_sign'] })
  const iss = `did:pkh:eip155:1:${address}`
  const sig = await signer.signMessage(formatAuthMessage(payload, iss))
  await wallet.approveSessionAuthenticate({ id, auths: [buildAuthObject(payload, { t: 'eip191', s: sig }, iss)] })
})
```

## Link Mode

Set `metadata.redirect = { universal: 'https://app.example/wc', linkMode: true }` on both sides. Requests and responses then travel as `?wc_ev=<base64url envelope>&topic=…` universal links, with no relay hop. On page load, call `client.dispatchEnvelope(location.href)`. Pass `linkMode: { openUrl }` to control how outgoing links are opened (in React Native, for example).

## Verify API

In browsers, `verify` is on by default: the dApp registers an attestation with `verify.walletconnect.org` (v3, an ES256 JWT checked against the server's P-256 key, with a v1 fallback). The attestation travels with `irn_publish`. Wallets receive `verifyContext.verified.validation` as `VALID`, `INVALID` or `UNKNOWN`, plus `isScam`, on `session_proposal`, `session_request` and `session_authenticate`.

## Relay client

Topics are (re)subscribed with `irn_batchSubscribe`, in chunks of 500. Relays that do not support it fall back to per-topic subscribe. Pass `webSocket: (url) => new WebSocket(url)` on Node < 22.

Tested against the real Reown relay with `REOWN_PROJECT_ID=… pnpm test:live`. Real mobile wallets have to be checked by hand: scan the example app's QR.
