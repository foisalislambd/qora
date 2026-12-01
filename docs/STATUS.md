# Status (0.1.0)

## Working and tested

| Area | Notes | Evidence |
| --- | --- | --- |
| Core store and actions | connect / disconnect / reconnect, multiple connections, persistence, SSR, reads, contract calls, multicall, signing, transactions, SIWE (EOA + ERC-1271), EIP-5792 | `core.test.ts` |
| ENS | Universal Resolver, **EIP-3668 CCIP-Read** (including the local batch gateway), ENSIP-11 coin types, avatar (https/ipfs/ar/data/NFT), registry fallback, full **ENSIP-15** | all 38,613 official ENSIP-15 vectors; CCIP unit tests; `live-ens.test.ts` (vitalik.eth, reverse lookup, jesse.base.eth) |
| WalletConnect v2 (our own) | Pairing, sessions, every Sign method, dApp and wallet roles, EIP-1193 provider | crypto KATs; e2e over `@qora/relay`; **live over `wss://relay.walletconnect.org`** |
| One-click auth | `wc_sessionAuthenticate`, CACAO + ReCaps, EIP-191 and EIP-1271 verification, request binding, fallback to propose | `auth.e2e.test.ts`; live Reown test |
| Link Mode | Universal-link transport (type-2 envelopes for the first request) | `auth.e2e.test.ts` (end to end) |
| Verify API | v3 attestation iframe + ES256 JWT, v1 fallback, `verifyContext` delivered to wallets | `auth.e2e.test.ts` (ES256-signed fixture through the relay) |
| Batch subscribe | `irn_batchSubscribe` (chunks of 500, fallback) | e2e + live Reown |
| Relay | RFC 6455 server, JWT auth, ack-based store-and-forward, **multi-node over Redis**, `/health`, `/ready`, `/metrics`, caps, graceful drain, Docker + compose | `e2e.test.ts`, `cluster.test.ts` (2 nodes + real Redis) |
| Coinbase Smart Wallet | keys.coinbase.com popup protocol (P-256 ECDH + AES-GCM through WebCrypto); extension used when present | `coinbaseSmartWallet.test.ts` (protocol-faithful fake popup) |
| Smart accounts | ERC-4337 v0.6–v0.9 hashes, bundler and ERC-7677 paymaster clients, SimpleAccount v0.7, Simple7702Account v0.8/0.9, EIP-7702 authorizations and type-4 transactions | vectors cross-checked with viem; full send pipeline against a mock bundler |
| Wallet logos | Official logos from the WalletConnect explorer CDN (`imageId` per wallet); nothing redistributed | registry/headless tests; screenshots |
| UI | Modal and button, light/dark, mobile bottom sheet, i18n, headless controller, QR (including dot style) | jsQR decodes; headless Chrome screenshots (`scripts/screenshots.mjs`) decode the live QR |
| Extensions | `embeddedWallet()` (email/social), `SwapProvider` + `executeSwap` + `lifi()`, `OnrampProvider` + `coinbaseOnramp()` | `extensions.test.ts`; live LI.FI quote |
| Adapters | React hooks, Vue composables, Svelte stores | unit tests; the React example builds |
| Tooling | CI (Node 22/24): build, typecheck, ESLint, Prettier, publint, tests with a Redis service, size-limit, example build; secret-gated live job; release from `VERSION.md` (npm trusted publishing + GitHub Packages) | `.github/workflows` |

## Not production-ready yet, and why

- **Real mobile wallets are not verified from CI or the build box.** Our client pairs, settles, signs and runs one-click auth with **our own wallet implementation over the real Reown relay**. A physical phone (MetaMask, Trust, Rainbow…) can't be driven from a headless box, so scanning the example's QR with real wallets is still a manual step.
- **Coinbase Smart Wallet** is tested only against a fake popup. The real keys.coinbase.com needs a user gesture and a passkey.
- **Verify API**: the v3 flow is implemented to spec but tested only with a locally signed attestation. Live `verify.walletconnect.org` attestations need a browser on a registered domain.
- **Smart accounts**: no live bundler or paymaster submission in CI, because that needs a vendor API key and funded accounts. Hash and serialisation vectors match viem.
- **Email/social login, swaps and on-ramp** are interfaces only, plus the keyless LI.FI adapter and a Coinbase Onramp URL builder that needs your backend. Each needs a provider account.
- **Relay**: Redis-backed horizontal scaling is tested with 2 nodes on one host. It has no push notifications, and no load or soak testing has been done. Third-party mobile wallets only use the WalletConnect relay anyway.
- **Not audited.** No third-party security audit has been done. Do not hold significant value behind it yet.
- **Published**: 0.1.0 is on npm (`@qora/*`, published from the maintainer's machine, so without provenance) and GitHub Packages (`@foisalislambd/*`). Later releases go through npm Trusted Publishing with provenance.
- The React data layer is a small built-in cache, not TanStack Query. Transaction toasts are not built.
