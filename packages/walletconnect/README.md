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
