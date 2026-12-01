# qora

[![CI](https://github.com/foisalislambd/qora/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/foisalislambd/qora/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/foisalislambd/qora)](LICENSE)
[![npm](https://img.shields.io/badge/npm-pending%20%40qora%20org-lightgrey)](#install)
[![GitHub Packages](https://img.shields.io/badge/GitHub%20Packages-%40foisalislambd-24292f?logo=github)](https://github.com/foisalislambd?tab=packages&repo_name=qora)
<!-- After the first publish, replace the badge above with:
[![npm](https://img.shields.io/npm/v/@qora/core)](https://www.npmjs.com/package/@qora/core)
[![bundle size](https://img.shields.io/bundlephobia/minzip/@qora/core)](https://bundlephobia.com/package/@qora/core) -->
![Node](https://img.shields.io/badge/node-%E2%89%A522-339933)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)
[![Contributor Covenant](https://img.shields.io/badge/Contributor%20Covenant-2.1-4baaaa.svg)](CODE_OF_CONDUCT.md)

**qora** is a lightweight, all‑in‑one wallet connection toolkit for web3 apps — an open alternative to Reown AppKit / RainbowKit, written **from scratch** in TypeScript.

## Features

- **Our own WalletConnect v2 implementation**:
  - pairing URIs, X25519 + HKDF + ChaCha20-Poly1305 envelopes, did:key/JWT relay auth and the full session lifecycle;
  - **one-click auth** (`wc_sessionAuthenticate`, SIWE + ReCaps), **Link Mode**, the **Verify API** and `irn_batchSubscribe`.

  It contains no `@walletconnect/*` or `@reown/*` code. It has been tested live against `wss://relay.walletconnect.org`.
- **Every wallet**:
  - injected extensions through **EIP-6963** auto-discovery;
  - **mobile wallets** through WalletConnect (QR + deep links), with official logos;
  - the **Coinbase Smart Wallet** (passkey popup) and the Coinbase extension;
  - Safe Apps;
  - Solana through the **Wallet Standard**.
- **Smart accounts**:
  - ERC-4337 user operations (EntryPoint v0.6 to v0.9), bundler and ERC-7677 paymaster clients;
  - SimpleAccount and **EIP-7702** Simple7702Account;
  - EIP-5792 `wallet_sendCalls`.
- **ENS**:
  - Universal Resolver and **EIP-3668 CCIP-Read**, so off-chain and L2 names such as `*.base.eth` resolve;
  - ENSIP-11 multichain addresses;
  - full **ENSIP-15** normalisation, passing all 38,613 official vectors.
- **Tiny and tree-shakable.** The minimal core (config + injected + connect + account) is **about 9.2 kB** min+brotli. Every package is ESM with `sideEffects: false`.
- **Only three runtime dependencies**, all audited and themselves dependency-free: `@noble/hashes`, `@noble/curves` and `@noble/ciphers`. Crypto is never hand-rolled; WebCrypto is used where appropriate.
- **Framework-agnostic** core and Web Component UI (themes, i18n en/bn/es/hi/zh), plus React, Vue and Svelte adapters and a headless mode.
- **Self-hostable relay** (`@qora/relay`): multi-node with Redis, health checks and Prometheus metrics.
- **Pluggable** interfaces for email/social login, swaps (LI.FI adapter included) and fiat on-ramps. Each needs a provider you choose.

| Connect modal | Connected (ENS, balance, chain switcher) |
| --- | --- |
| ![connect modal](docs/modal.png) | ![account](docs/account.png) |

| Dark | Mobile | Bangla |
| --- | --- | --- |
| ![dark](docs/screenshots/02-connect-modal-dark.png) | ![mobile](docs/screenshots/11-mobile-connected.png) | ![bangla](docs/screenshots/13-bangla-connected.png) |

## Packages

| Package | What it does | Size¹ |
| --- | --- | --- |
| [`@qora/core`](packages/core) | Store, typed events, storage + auto-reconnect, chain registry, injected/EIP-6963 and mock connectors, every action, ENS with CCIP-Read, the extension interfaces (login, swap, on-ramp), the error hierarchy | 9.2 kB minimal / 31 kB all |
| [`@qora/utils`](packages/utils) | hex/bytes, keccak256, EIP-55, units, ABI + human-readable ABI, EIP-712, EIP-191, recovery, SIWE, RLP, EIP-7702 authorizations, local accounts, JSON-RPC transports. Full ENSIP-15 in `@qora/utils/ensip15` | 22 kB all · ensip15 18 kB |
| [`@qora/walletconnect`](packages/walletconnect) | From-scratch WalletConnect v2: envelopes, URIs, did:key JWT, relay client, Sign engine (dApp **and** wallet roles), one-click auth, Link Mode, Verify, EIP-1193 provider | 37.7 kB |
| [`@qora/connectors`](packages/connectors) | `walletConnect()`, `coinbaseWallet()` (extension + Smart Wallet), `safe()` | 38.8 kB with WC · 8 kB Coinbase |
| [`@qora/smart-account`](packages/smart-account) | ERC-4337 (v0.6–v0.9), bundler and paymaster clients, SimpleAccount, Simple7702Account, EIP-7702 type-4 transactions | 23.9 kB |
| [`@qora/ui`](packages/ui) | `<qora-modal>` / `<qora-button>` Web Components, our own QR encoder, themes, i18n, headless controller, official wallet logos | 20.6 kB |
| [`@qora/react`](packages/react) | Hooks: `useAccount`, `useConnect`, `useBalance`, `useSignMessage`, `useWriteContract`, `useSendCalls`, `useSignIn`, `useSwapQuote`… | 1.5 kB minimal / 26 kB all |
| [`@qora/vue`](packages/vue) | Composables + `QoraPlugin` | 9.5 kB |
| [`@qora/svelte`](packages/svelte) | Svelte stores | 7.7 kB |
| [`@qora/solana`](packages/solana) | Solana through the Wallet Standard | 1.7 kB |
| [`@qora/registry`](packages/registry) | Wallet metadata (rdns, deep links, explorer logo ids) + remote loader | 2.8 kB |
| [`@qora/relay`](packages/relay) | Zero-dependency Node WebSocket relay: store-and-forward, Redis cluster, `/health` `/ready` `/metrics`, Docker + compose | server |

¹ From `pnpm size`: minified + brotli, including dependencies. Adapters exclude their framework. Budgets are enforced in CI.

## Install

qora is published to two registries with the same code and versions.

**npm** (`@qora/*`):

```bash
pnpm add @qora/core @qora/connectors @qora/ui      # vanilla / Web Components
pnpm add @qora/react                               # + React hooks (or @qora/vue, @qora/svelte)
```

> The npm packages appear once the `@qora` organisation exists on npmjs.com and the first version is published (see [ROADMAP](ROADMAP.md)). Until then, use GitHub Packages or build from source.

**GitHub Packages** (`@foisalislambd/*`, identical builds with the scope renamed):

```bash
# .npmrc in your project
@foisalislambd:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}   # a token with read:packages; GitHub requires auth even for public packages
```

```bash
pnpm add @foisalislambd/core @foisalislambd/connectors @foisalislambd/ui
```

Import from `@foisalislambd/core` etc. instead of `@qora/core`; the APIs are the same.

Requires an ESM bundler (Vite, webpack 5, Next.js…) and, for Node, version 22 or later. WalletConnect needs a free project id from [dashboard.reown.com](https://dashboard.reown.com).

## Quick start

```ts
import { createConfig, mainnet, base, injected } from '@qora/core'
import { walletConnect, coinbaseWallet } from '@qora/connectors'
import { createQora } from '@qora/ui'

export const config = createConfig({
  chains: [mainnet, base],
  connectors: [
    injected(),                       // + every EIP-6963 wallet is added automatically
    coinbaseWallet(),
    walletConnect({ projectId: '<free id from dashboard.reown.com>' }),
  ],
})

createQora({ config, themeMode: 'auto', locale: 'en' })
```

```html
<qora-button></qora-button>
```

React:

```tsx
import { QoraProvider, useAccount, useBalance, useSignMessage } from '@qora/react'

function Profile() {
  const { address, chain } = useAccount()
  const { data } = useBalance()
  const { signMessage } = useSignMessage()
  return <button onClick={() => signMessage({ message: 'gm' })}>{address} · {data?.formatted} {data?.symbol}</button>
}
// <QoraProvider config={config}><Profile /></QoraProvider>
```

Framework‑free actions:

```ts
import { connect, getAccount, readContract, writeContract, waitForTransactionReceipt, signInWithEthereum, sendCalls } from '@qora/core'
import { parseAbi } from '@qora/utils'

const abi = parseAbi(['function balanceOf(address) view returns (uint256)', 'function transfer(address,uint256) returns (bool)'])
const bal = await readContract(config, { address: token, abi, functionName: 'balanceOf', args: [getAccount(config).address] })
const hash = await writeContract(config, { address: token, abi, functionName: 'transfer', args: [to, 10n] })
await waitForTransactionReceipt(config, { hash })
const { message, signature, valid } = await signInWithEthereum(config, { statement: 'Sign in' })
```

## Architecture

```
            ┌──────────── @qora/ui (Web Components, QR, i18n, headless) ───────────┐
 React/Vue/ │                                                                      │
 Svelte  ──►│                 @qora/core  (config store · events · storage)       │
 adapters   │   actions: account, balance, contracts, multicall, sign, tx, ENS,   │
            │            SIWE, EIP-5792                                           │
            └───────┬───────────────┬────────────────┬──────────────┬─────────────┘
                    │ Connector plugin API (connect/disconnect/getProvider/events)│
          injected + EIP-6963   walletConnect()   coinbaseWallet()   safe()   your own
                                     │
                         @qora/walletconnect (own WC v2 client)
                    pairing URI · X25519/HKDF/ChaCha20-Poly1305 · did:key JWT
                    Sign engine (propose/settle/update/extend/delete/ping/request)
                                     │  wss (irn_publish / irn_subscribe)
                 wss://relay.walletconnect.org (default)  or  @qora/relay (self-hosted)
```

- **Reads** (balances, contracts, ENS, receipts) go to per‑chain JSON‑RPC transports (`http()` with batching/retries, `fallback()`); **wallet requests** (sign, send, switch chain) go to the active connector's EIP‑1193 provider.
- **Connectors are plugins**: implement `ConnectorImpl` (see `packages/core/src/types.ts`) and pass it to `createConfig` or `config.addConnector()`.
- **Sessions persist** (localStorage / cookie / custom storage) and auto‑reconnect on load, including late EIP‑6963 announcements.
- **relayUrl is configurable** everywhere. Today mobile wallets (MetaMask, Trust, Rainbow…) only talk to the WalletConnect relay, so the default is `wss://relay.walletconnect.org` and each app supplies its own free `projectId`. `@qora/relay` is ready for your own wallet app, or for wallets that later add support for it.

## Development

```bash
pnpm install
pnpm build          # tsup, all packages (ESM + d.ts)
pnpm typecheck      # tsc over the whole monorepo
pnpm lint           # ESLint; pnpm format:check (Prettier); pnpm lint:pkg (publint)
pnpm test           # vitest: known-answer vectors, QR decoded by jsQR, WC dApp↔wallet via our relay, 2-node Redis relay cluster
pnpm test:live      # opt-in: real Reown relay (needs REOWN_PROJECT_ID), ENS mainnet, LI.FI quote
node scripts/screenshots.mjs   # headless-Chrome run of the example with an EIP-6963 mock wallet
pnpm size           # size-limit report
pnpm build:example  # examples/react-app (Vite + React)
pnpm --filter qora-example-react dev
pnpm --filter @qora/relay start   # local relay on ws://localhost:8787
```

Releases use [changesets](https://github.com/changesets/changesets) (`pnpm changeset`, `pnpm version-packages`) and are published from GitHub Actions: npm through Trusted Publishing (OIDC, with provenance), plus GitHub Packages. See [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md) and [CHANGELOG.md](CHANGELOG.md).

## Documentation

- Package READMEs: [`packages/*/README.md`](packages) (API and examples per package)
- [Architecture](docs/ARCHITECTURE.md): packages, data flow, WalletConnect layers, relay design
- [Status](docs/STATUS.md): what is complete and what is not production-ready yet
- [Roadmap](ROADMAP.md)
- [Example app](examples/react-app)

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md), then open an issue or a pull request. How decisions are made is in [GOVERNANCE.md](GOVERNANCE.md); where to get help is in [SUPPORT.md](SUPPORT.md). Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md). If you use qora in research, see [CITATION.cff](CITATION.cff).

## Status

See [docs/STATUS.md](docs/STATUS.md) for what is complete, what is partial, and the roadmap.

## License

[MIT](LICENSE). Wallet logos are trademarks of their owners. They are loaded from the WalletConnect explorer CDN at runtime, not redistributed (see `packages/registry`).

## Star history

[![Star History Chart](https://api.star-history.com/svg?repos=foisalislambd/qora&type=Date)](https://star-history.com/#foisalislambd/qora&Date)
