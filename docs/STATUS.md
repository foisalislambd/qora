# Status (v0.1.0)

## Working and tested

| Area | Notes | Tests |
| --- | --- | --- |
| Core store | connect / disconnect / reconnect, multiple connections, account & chain events, `watchAccount`, persistence (local/cookie/memory/custom), late EIP‑6963 reconnect | `core.test.ts` |
| Injected + EIP‑6963 | auto‑discovery, dedupe, `wallet_switchEthereumChain` with `wallet_addEthereumChain` fallback (4902), shim‑disconnect | `core.test.ts` + headless Chrome run |
| Utils | hex, keccak256, EIP‑55, units, ABI (tuples, arrays, dynamic types), human‑readable ABI parser, EIP‑712, EIP‑191, ecrecover, SIWE create/parse/validate, namehash | Solidity‑docs ABI vector, EIP‑712 spec "Mail" vector, EIP‑55 vectors, namehash vectors |
| Read actions | `getBalance` (native/ERC‑20), `readContract`, `multicall` (Multicall3), `estimateGas`, receipts + `waitForTransactionReceipt`, `watchBlockNumber`, ENS name/address/text/avatar | stubbed transport + live RPC in the example |
| Wallet actions | `signMessage`, `signTypedData`, `sendTransaction`, `writeContract`, `simulateContract`, `watchAsset`, `signInWithEthereum` (EOA + ERC‑1271), EIP‑5792 `getCapabilities` / `sendCalls` / `getCallsStatus` / `waitForCallsStatus` / `showCallsStatus` | mock connector |
| WalletConnect v2 (own) | pairing URI, type 0/1/2 envelopes, did:key + EdDSA JWT, relay client (reconnect, offline queue, resubscribe, ack, dedupe), Sign engine: propose / settle / request / event / update / extend / ping / delete, both dApp **and** wallet roles, session restore after reload, EIP‑1193 provider | RFC 7748 X25519, node:crypto cross‑checks for HKDF & ChaCha20‑Poly1305, RFC 8032 key, base58 vectors, **full end‑to‑end dApp↔wallet over `@qora/relay`** |
| Relay server | RFC 6455 WebSocket server (no deps), JWT auth, projectId allow‑list, store‑and‑forward with TTL, per‑client token‑bucket rate limit, heartbeat, `/health`, Dockerfile, CLI | e2e tests |
| UI | `<qora-modal>` (wallet list with installed/recent first, search, QR, deep links, connecting/error/get‑wallet/account/chain views), `<qora-button>` (address/ENS/avatar/balance/network), light/dark/auto, CSS variables, mobile bottom sheet, i18n en/bn/es/hi/zh, headless controller | QR decoded by jsQR at all ECC levels incl. version ≥ 7; headless test; Chrome screenshots in `docs/` |
| Adapters | React hooks, Vue composables + plugin, Svelte stores | Vue & Svelte unit tests; React compiled by the example |
| Solana | Wallet Standard registry (app‑ready / register‑wallet), connect (silent auto‑connect), signMessage, signTransaction, signAndSendTransaction, balance | `solana.test.ts` |

## Partial / not yet implemented

- **Interop with real mobile wallets over `wss://relay.walletconnect.org` is not yet verified** — the protocol follows the spec and passes our own end‑to‑end tests, but needs a real `projectId` and a real wallet (MetaMask/Trust/Rainbow mobile) to confirm. This is the #1 next step.
- WalletConnect extras: `wc_sessionAuthenticate` (one‑click auth / CACAO), Link Mode, Verify API attestation, `irn_batchSubscribe` in the client, Notify/Push.
- Coinbase Wallet: extension/in‑app browser only. The Coinbase **Smart Wallet** popup protocol (keys.coinbase.com) is not implemented; on mobile use WalletConnect deep link (`cbwallet://`).
- ENS: no CCIP‑Read / ENSIP‑10 wildcard resolution; name normalisation is simplified (NFC + lowercase, not full ENSIP‑15); NFT avatars via the ENS metadata service.
- Smart accounts: EIP‑5792 is supported; EIP‑4337 bundler / EIP‑7702 helpers are not.
- UI: no email/social login, swaps or on‑ramp (by design for now); transaction toasts not built; registry entries use monogram icons (no bundled logos).
- React data layer is a small built‑in cache, not TanStack Query.
- Relay: single node, in‑memory; no Redis/cluster, no push notifications.
- Not published to npm yet (scope `@qora`).

## Roadmap

1. Test against live Reown relay + MetaMask/Trust/Rainbow mobile; fix any interop gaps.
2. `wc_sessionAuthenticate` + SIWX, Link Mode.
3. Coinbase Smart Wallet protocol; EIP‑4337/7702 helpers.
4. ENSIP‑10/CCIP‑Read, full ENSIP‑15.
5. Wallet logos in registry (hosted), transaction toasts, more locales.
6. Relay: Redis‑backed mailbox, horizontal scaling, push.
7. Publish `@qora/*` with changesets; docs site.
