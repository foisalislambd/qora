# Architecture

This document explains how qora is put together: the packages, how they depend on each other, and how the main flows work. For what is finished and what is not, see [STATUS.md](STATUS.md).

## Design principles

- **From scratch, small surface.** No `@walletconnect/*`, `@reown/*`, viem or ethers code. The only runtime dependencies are the audited, dependency-free `@noble/hashes`, `@noble/curves` and `@noble/ciphers`. WebCrypto is used where the platform provides it (P-256, AES-GCM).
- **Tree-shakable ESM.** Every package is ESM with `sideEffects: false`. Features are plain functions, so an app that only uses injected wallets never ships WalletConnect. Size budgets are enforced in CI (`.size-limit.json`).
- **Framework-agnostic core.** State and actions live in `@qora/core`. React, Vue and Svelte packages are thin adapters; the UI is Web Components plus a headless controller.
- **Plugins over special cases.** Wallets are connectors that implement one interface. Login, swap and on-ramp vendors plug in behind interfaces.
- **Typed errors.** Public APIs throw subclasses of `QoraError` (`@qora/utils`), which carry `shortMessage`, `details` and `cause`.

## Package graph

```
                 @noble/hashes · @noble/curves · @noble/ciphers
                                  │
                             @qora/utils ─────────────────────────────┐
                 (hex, keccak, ABI, EIP-712, RLP, signatures,         │
                  SIWE, EIP-7702, transports, ENSIP-15 subpath)       │
                  │                    │                              │
             @qora/core       @qora/walletconnect              @qora/smart-account
     (config store, events,   (WC v2 crypto, relay client,     (ERC-4337, bundler +
      storage, chains,         Sign engine, auth, Verify,       paymaster clients,
      injected/EIP-6963,       Link Mode, EIP-1193 provider)    SimpleAccount, 7702)
      actions, ENS/CCIP,              │          │
      extensions)                     │      @qora/relay (Node server)
        │   │   │   │                 │
        │   │   │   └── @qora/connectors (walletConnect, coinbaseWallet, safe)
        │   │   │
        │   │   └────── @qora/ui ── @qora/registry (wallet metadata + logos)
        │   │
        │   └────────── @qora/react · @qora/vue · @qora/svelte
        │
   @qora/solana (Wallet Standard, independent)
```

Arrows point from dependants to dependencies. `@qora/registry` and `@qora/solana` have no dependencies.

## Core: config, store and connectors

`createConfig()` (`packages/core/src/config.ts`) builds a small observable store holding chains, transports, connectors, connections and status. It:

1. Instantiates each connector factory with shared context (chains, storage, emitter).
2. Listens for **EIP-6963** `announceProvider` events and adds a connector for every injected wallet, de-duplicated by `rdns`.
3. Persists the active connection to the configured storage (localStorage, cookie or custom) and **auto-reconnects** on load, including wallets that announce late.

A connector implements `ConnectorImpl` (`packages/core/src/types.ts`): `connect`, `disconnect`, `getAccounts`, `getChainId`, `getProvider`, `switchChain` and event hooks. Optional flags such as `installed` and `ready` let the UI hide wallets that cannot be used.

**Actions** (`packages/core/src/actions/`) are plain functions taking the config. They split traffic two ways:

- **Reads** (balances, `call`, multicall, ENS, receipts) go to per-chain JSON-RPC transports (`http()` with batching and retries, `fallback()`).
- **Wallet requests** (signing, sending, switching chains, EIP-5792 calls) go to the active connector's EIP-1193 provider.

`call()` transparently follows **EIP-3668 CCIP-Read**: an `OffchainLookup` revert triggers a gateway request (`ccip.ts`) and a callback call. ENS uses the Universal Resolver on top of this, so offchain and L2 names resolve, and names are normalised with ENSIP-15 first.

## WalletConnect v2

`@qora/walletconnect` implements the protocol in layers:

| Layer | File | Responsibility |
| --- | --- | --- |
| Crypto | `crypto.ts` | X25519 key agreement, HKDF-SHA256 symmetric keys, ChaCha20-Poly1305 envelopes (types 0, 1 and 2), topic derivation |
| Auth | `jwt.ts` | `did:key` Ed25519 JWT for relay authentication |
| Transport | `relay.ts` | IRN JSON-RPC over WebSocket: publish, subscribe, `irn_batchSubscribe`, acks, reconnect with resubscribe, publish draining |
| Pairing | `uri.ts` | `wc:` pairing URIs and Link Mode universal links |
| Sign engine | `client.ts` | Session propose/settle/update/extend/delete/ping/request/event in both dApp and wallet roles |
| One-click auth | `auth.ts` | `wc_sessionAuthenticate`, CAIP-122 CACAOs, SIWE messages, ReCaps, signature and request-binding checks, fallback to propose |
| Verify | `verify.ts` | v3 attestation (ES256 JWT) with v1 fallback; produces `verifyContext` for wallets |
| Provider | `provider.ts` | EIP-1193 provider over a session, used by `walletConnect()` |

**Connection flow (dApp side):**

1. `connect()` creates a pairing topic and symmetric key, subscribes to it and shows the `wc:` URI as a QR or deep link.
2. It publishes `wc_sessionAuthenticate` (if requested) and `wc_sessionPropose`. The wallet answers on a response topic derived from the dApp's public key.
3. On approval both sides derive the session key with X25519 + HKDF, subscribe to the session topic and settle.
4. Requests (`personal_sign`, `eth_sendTransaction`…) are encrypted envelopes published on the session topic. With Link Mode enabled and supported by both sides, they travel as universal links instead of over the relay.

The relay URL is configurable. Mobile wallets today only use `wss://relay.walletconnect.org`, which needs a free project id.

## Relay

`@qora/relay` is a zero-dependency Node server (`ws.ts` is its own RFC 6455 implementation) speaking the IRN protocol:

- JWT authentication and optional project-id allow-list.
- **Store-and-forward** with acks: messages are kept per topic until a subscriber acknowledges them, and re-delivered otherwise.
- **Pluggable storage** (`storage.ts`): in-memory by default, or **Redis** (`redis.ts`, a small RESP2 client) for multiple nodes. Nodes fan messages out over Redis pub/sub, so a dApp and a wallet can sit on different nodes.
- Operations: `/health`, `/ready`, Prometheus `/metrics` (`metrics.ts`), rate limits, connection/subscription/mailbox caps, graceful drain. A Dockerfile and a two-node compose file are included.

## Connectors

`@qora/connectors` adds wallets that need more than an injected provider:

- `walletConnect()` wraps the WalletConnect provider and exposes the pairing URI to the UI.
- `coinbaseWallet()` uses the Coinbase extension when present and otherwise the **Coinbase Smart Wallet** popup protocol (`coinbaseSmartWallet.ts`: P-256 ECDH and AES-256-GCM through WebCrypto, `postMessage` to `keys.coinbase.com`).
- `safe()` talks to the Safe Apps iframe host.

## Smart accounts

`@qora/smart-account` builds and hashes ERC-4337 user operations for EntryPoint v0.6–v0.9, talks to bundlers (`eth_sendUserOperation`, gas estimation, receipts) and ERC-7677 paymasters, and implements SimpleAccount and Simple7702Account. EIP-7702 authorizations (hash, sign, recover, delegation detection) and type-4 transactions build on `@qora/utils`.

## UI

`@qora/ui` provides `<qora-modal>` and `<qora-button>` Web Components with shadow-DOM styles, light/dark themes, i18n and a mobile bottom sheet. The same state machine is exported as a headless controller for custom UIs. QR codes come from our own encoder (`qr.ts`); finder and alignment patterns stay square in dot style so standard decoders read them. Wallet logos come from `@qora/registry` and are fetched from the WalletConnect explorer CDN at runtime. Wallet-supplied icons are treated as untrusted (only `https:` and `data:image/*`, text HTML-escaped).

## Extensions

`@qora/core` (`src/extensions/`) defines provider-agnostic interfaces:

- `EmbeddedWalletProvider` + `embeddedWallet()` connector for email/social login;
- `SwapProvider` + `getSwapQuote` / `executeSwap` (handles ERC-20 approvals) with a keyless LI.FI adapter;
- `OnrampProvider` + `openOnramp()` with a Coinbase Onramp URL builder.

## Testing strategy

- **Known-answer vectors** for crypto, ABI, EIP-712, ENSIP-15 (all 38,613 official vectors), ERC-4337 and EIP-7702.
- **Integration**: a dApp and a wallet built from `@qora/walletconnect` talk through a real `@qora/relay` in-process, including a two-node Redis cluster.
- **Live (opt-in)**: the same flows against the real Reown relay, ENS on mainnet and a LI.FI quote (`pnpm test:live`).
- **Browser**: `scripts/screenshots.mjs` drives the example app in headless Chrome with an EIP-6963 mock wallet and decodes the rendered QR.

## Repository layout

```
packages/*        published libraries (see the table in the README)
examples/react-app  Vite + React demo
scripts/          screenshot harness and generators
docs/             STATUS, ARCHITECTURE, screenshots
.changeset/       pending release notes
.github/          CI, release, Dependabot, templates
```
