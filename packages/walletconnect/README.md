<div align="center">

<a href="https://github.com/foisalislambd/qora"><img src="https://raw.githubusercontent.com/foisalislambd/qora/main/assets/logo.svg" alt="qora" width="64"></a>

# @qora/walletconnect

A from-scratch WalletConnect v2 client: envelopes, pairing URIs, did:key relay auth, Sign engine for dApps and wallets, one-click auth, Link Mode, Verify API and an EIP-1193 provider.

[![npm](https://img.shields.io/npm/v/@qora/walletconnect?color=5b5bf7)](https://www.npmjs.com/package/@qora/walletconnect)
[![downloads](https://img.shields.io/npm/dm/@qora/walletconnect?color=00b3ff)](https://www.npmjs.com/package/@qora/walletconnect)
[![license](https://img.shields.io/github/license/foisalislambd/qora)](https://github.com/foisalislambd/qora/blob/main/LICENSE)

Part of [qora](https://github.com/foisalislambd/qora), the lightweight wallet connection toolkit.

</div>

## Install

```bash
# npm
pnpm add @qora/walletconnect

# GitHub Packages (same build as @foisalislambd/walletconnect; needs @foisalislambd:registry=https://npm.pkg.github.com in .npmrc)
pnpm add @foisalislambd/walletconnect
```

## Usage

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

## Links

- [qora on GitHub](https://github.com/foisalislambd/qora) · [documentation](https://github.com/foisalislambd/qora#readme) · [architecture](https://github.com/foisalislambd/qora/blob/main/docs/ARCHITECTURE.md)
- [npm](https://www.npmjs.com/package/@qora/walletconnect) · [GitHub Packages](https://github.com/foisalislambd/qora/pkgs/npm/walletconnect) · [source](https://github.com/foisalislambd/qora/tree/main/packages/walletconnect)
- [Changelog](https://github.com/foisalislambd/qora/blob/main/CHANGELOG.md) · [Issues](https://github.com/foisalislambd/qora/issues) · [Security](https://github.com/foisalislambd/qora/blob/main/SECURITY.md)

## License

[MIT](https://github.com/foisalislambd/qora/blob/main/LICENSE)
