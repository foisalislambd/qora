# Changelog

All notable changes to this monorepo. Versions are managed with [changesets](https://github.com/changesets/changesets). From the next release on, per-package changelogs are written to `packages/*/CHANGELOG.md`. **Not published to npm yet.**

## Unreleased: 0.2.0 (production hardening)

### WalletConnect (`@qora/walletconnect`)
- `wc_sessionAuthenticate` one-click auth:
  - CAIP-122 CACAOs, with EIP-5573 ReCaps built from the requested methods;
  - EIP-191 and EIP-1271 verification, with request binding;
  - fallback to `wc_sessionPropose` when the wallet lacks support.
- **Link Mode**: universal-link transport, type-2 envelopes, base64url `wc_ev`.
- **Verify API**:
  - v3 attestation iframe, with the ES256 JWT checked against the P-256 key and a v1 fallback;
  - the attestation travels with `irn_publish`;
  - `verifyContext` is passed to wallet events.
- `irn_batchSubscribe`, sent in chunks of 500 and falling back to single subscribes. Disconnect now drains pending publishes.
- **Live test against `wss://relay.walletconnect.org`**: pair, settle, `personal_sign`, ping and disconnect, plus one-click auth.

### Relay (`@qora/relay`)
- Multi-node: pluggable `RelayStorage`, with `MemoryStorage` and `RedisStorage` (RESP2, pub/sub fan-out).
- Ack-based delivery with re-delivery after 30 s.
- `/health`, `/ready` and Prometheus `/metrics` (optionally token-protected).
- Connection and subscription caps; graceful drain with close code 1012.
- `docker-compose.yml` with 2 nodes, Redis and Caddy.

### Connectors (`@qora/connectors`)
- **Coinbase Smart Wallet**: the keys.coinbase.com popup protocol (ECDH P-256 and AES-GCM via WebCrypto). `coinbaseWallet()` picks the extension when present and the Smart Wallet otherwise.

### Core (`@qora/core`)
- **ENS**:
  - Universal Resolver;
  - **EIP-3668 CCIP-Read**, including the local batch gateway;
  - ENSIP-11 coin types and `getEnsResolver`;
  - automatic `OffchainLookup` handling in `call` / `readContract`.
- **Pluggable extensions**:
  - `embeddedWallet()` for email/social login;
  - `SwapProvider` + `executeSwap` + `lifi()`;
  - `OnrampProvider` + `openOnramp` + `coinbaseOnramp()`.
  - All need a provider.
- Shared `QoraError` hierarchy, re-exported from `@qora/utils`.

### Utils (`@qora/utils`)
- **Full ENSIP-15 normalisation** (`@qora/utils/ensip15`), passing all 38,613 official vectors.
- RLP, EIP-7702 authorizations (hash, sign, recover, delegation detection), local accounts (`privateKeyToAccount`).

### Smart accounts (`@qora/smart-account`, new)
- ERC-4337 user operations for EntryPoint v0.6–v0.9: hashing, packing and EIP-712.
- Bundler client and ERC-7677 paymaster client.
- `SimpleAccount` (v0.7) and `Simple7702Account` (v0.8/v0.9).
- `prepareUserOperation` / `sendUserOperation`.
- EIP-7702 type-4 transaction serialisation and signing.

### Registry and UI
- Official wallet logos hot-linked from the WalletConnect explorer CDN (`imageId` per wallet, `walletImageUrl`). No logos are redistributed.
- React hooks `useSwapQuote`, `useExecuteSwap`, `useOnramp` and `useEmbeddedLogin`.

### Tooling
- GitHub Actions CI on Node 22 and 24: build, typecheck, ESLint, Prettier check, publint, tests (with a Redis service), size-limit and the example build. A secret-gated live-test job.
- Changesets version-only release workflow (no publish).
- ESLint and Prettier.
- MIT LICENSE in every package, CONTRIBUTING, SECURITY.
- Package exports gained `default` and `./package.json`, plus `publishConfig` and `engines`.

## 0.1.0

The initial from-scratch implementation:

- core store and actions;
- injected / EIP-6963, WalletConnect v2 client (dApp and wallet roles), Coinbase extension and Safe connectors;
- Web Component modal and button with QR, themes and i18n (en/bn/es/hi/zh);
- React, Vue and Svelte adapters;
- Solana through the Wallet Standard;
- wallet registry;
- self-hostable relay.
