<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo-wordmark-dark.svg">
  <img src="assets/logo-wordmark-light.svg" alt="qora" width="260">
</picture>

### Connect every wallet. Ship less code.

A lightweight, all-in-one wallet connection toolkit for web3 apps, written from scratch in TypeScript.<br>
Its own WalletConnect v2 client, EIP-6963, Coinbase Smart Wallet, ENS, smart accounts, a drop-in modal and a self-hostable relay.

[![CI](https://github.com/foisalislambd/qora/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/foisalislambd/qora/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@qora/core?label=npm&color=5b5bf7)](https://www.npmjs.com/package/@qora/core)
[![npm downloads](https://img.shields.io/npm/dm/@qora/core?color=00b3ff)](https://www.npmjs.com/package/@qora/core)
[![bundle size](https://img.shields.io/bundlephobia/minzip/@qora/core?label=core%20min%2Bgzip)](https://bundlephobia.com/package/@qora/core)
[![License: MIT](https://img.shields.io/github/license/foisalislambd/qora)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-12a150.svg)](CONTRIBUTING.md)

[Quick start](#quick-start) · [Packages](#packages) · [Screenshots](#screenshots) · [Architecture](#architecture) · [Docs](docs/ARCHITECTURE.md) · [Roadmap](ROADMAP.md) · [Contributing](CONTRIBUTING.md)

<img src="docs/modal.png" alt="qora connect modal" width="720">

</div>

## Why qora?

[Reown AppKit](https://reown.com/appkit) (formerly Web3Modal) is the mature, widely used option and has a large team behind it. qora is a smaller, independent alternative for apps that care about what they ship:

| | qora | Typical AppKit setup |
| --- | --- | --- |
| WalletConnect client | Own implementation, no `@walletconnect/*` or `@reown/*` code | Reown / WalletConnect SDK |
| Runtime dependencies | 3, all audited and dependency-free: `@noble/hashes`, `@noble/curves`, `@noble/ciphers` | The Reown SDK stack plus viem/wagmi or ethers |
| Minimal bundle | About 9.2 kB min+brotli for config + injected wallets + connect | Larger; WalletConnect and UI are bundled together |
| Relay | Default Reown relay, or self-host `@qora/relay` (Docker, Redis cluster, metrics) | Reown relay |
| UI | Web Components that work in any framework, plus a headless controller | Web Components |
| Frameworks | Vanilla, React, Vue, Svelte | Vanilla, React, Vue, Svelte and more |
| Maturity | Pre-1.0, **not audited** | Production-proven |

Pick qora when you want a small, readable, tree-shakable stack you can audit and self-host. Pick AppKit when you need its hosted features (email and social wallets, analytics, on-ramp and swaps out of the box) today. qora has interfaces for these that you connect to a provider of your choice.

## Features

<table>
<tr>
<td width="33%" valign="top">

**🔌 Every wallet**<br>
Injected extensions via **EIP-6963** auto-discovery · mobile wallets via **WalletConnect** QR and deep links · **Coinbase Smart Wallet** (passkeys) and extension · Safe Apps · Solana **Wallet Standard**

</td>
<td width="33%" valign="top">

**🔐 Own WalletConnect v2**<br>
X25519 + HKDF + ChaCha20-Poly1305 · did:key JWT relay auth · full session lifecycle · **one-click auth** (SIWE + ReCaps) · **Link Mode** · **Verify API** · batch subscribe · tested live on the Reown relay

</td>
<td width="33%" valign="top">

**🪶 Tiny and tree-shakable**<br>
ESM, `sideEffects: false`, size budgets in CI · about 9.2 kB minimal core · crypto never hand-rolled · strict TypeScript and typed `QoraError`s

</td>
</tr>
<tr>
<td valign="top">

**🏷️ ENS done right**<br>
Universal Resolver · **CCIP-Read (EIP-3668)**, so `*.base.eth` and other offchain names resolve · ENSIP-11 multichain addresses · avatars · full **ENSIP-15** normalisation (all 38,613 official vectors)

</td>
<td valign="top">

**🧠 Smart accounts**<br>
**ERC-4337** user operations (EntryPoint v0.6 to v0.9) · bundler and ERC-7677 paymaster clients · SimpleAccount · **EIP-7702** authorizations and Simple7702Account · **EIP-5792** `wallet_sendCalls`

</td>
<td valign="top">

**🎨 Drop-in UI**<br>
`<qora-modal>` and `<qora-button>` · light/dark/auto themes · mobile bottom sheet · i18n (en, bn, es, hi, zh) · official wallet logos · own QR encoder · headless mode for custom UIs

</td>
</tr>
<tr>
<td valign="top">

**⚛️ Framework adapters**<br>
React hooks · Vue composables · Svelte stores · the same actions in plain JS (reads, contracts, multicall, signing, transactions, SIWE)

</td>
<td valign="top">

**🛰️ Self-hostable relay**<br>
Zero-dependency Node server · store-and-forward with acks · multi-node over Redis · `/health`, `/ready`, Prometheus `/metrics` · Docker and compose

</td>
<td valign="top">

**🧩 Pluggable extensions**<br>
Interfaces for email/social login, swaps (LI.FI adapter included) and fiat on-ramps (Coinbase Onramp helper), so you choose the provider

</td>
</tr>
</table>

## Install

From **npm**:

```bash
pnpm add @qora/core @qora/connectors @qora/ui   # core + wallets + modal
pnpm add @qora/react                            # or @qora/vue / @qora/svelte
```

From **GitHub Packages** (same builds, published as `@foisalislambd/*`):

```ini
# .npmrc. GitHub Packages needs a token with read:packages, even for public packages.
@foisalislambd:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}
```

```bash
pnpm add @foisalislambd/core @foisalislambd/connectors @foisalislambd/ui
```

With GitHub Packages, import from `@foisalislambd/<name>` instead of `@qora/<name>`. The APIs are identical.

You need an ESM bundler (Vite, webpack 5, Next.js…) and, on Node, version 22 or later. Mobile wallets connect through WalletConnect, which needs a free project id from [dashboard.reown.com](https://dashboard.reown.com).

## Quick start

### Vanilla JS / Web Components

```ts
// qora.ts
import { createConfig, mainnet, base, injected } from '@qora/core'
import { walletConnect, coinbaseWallet } from '@qora/connectors'
import { createQora } from '@qora/ui'

export const config = createConfig({
  chains: [mainnet, base],
  connectors: [
    injected(), // every EIP-6963 wallet is added automatically
    coinbaseWallet(),
    walletConnect({ projectId: import.meta.env.VITE_REOWN_PROJECT_ID }),
  ],
})

export const qora = createQora({ config, themeMode: 'auto', locale: 'en' })
```

```html
<qora-button></qora-button>
```

```ts
import { getAccount, getBalance, signMessage, watchAccount } from '@qora/core'

watchAccount(config, { onChange: (a) => console.log(a.address, a.chainId) })
const { address } = getAccount(config)
const balance = await getBalance(config, { address: address! })
const signature = await signMessage(config, { message: 'gm' })
```

### React

```tsx
import { QoraProvider, useAccount, useBalance, useSignMessage } from '@qora/react'
import { config, qora } from './qora'

function Profile() {
  const { address, isConnected } = useAccount()
  const { data: balance } = useBalance()
  const { signMessage } = useSignMessage()
  if (!isConnected) return <button onClick={() => qora.open()}>Connect wallet</button>
  return (
    <button onClick={() => signMessage({ message: 'gm' })}>
      {address} · {balance?.formatted} {balance?.symbol}
    </button>
  )
}

export const App = () => (
  <QoraProvider config={config}>
    <Profile />
  </QoraProvider>
)
```

### Vue

```ts
// main.ts
import { createApp } from 'vue'
import { QoraPlugin } from '@qora/vue'
import { config } from './qora'
import App from './App.vue'

createApp(App).use(QoraPlugin, { config }).mount('#app')
```

```vue
<script setup lang="ts">
import { useAccount, useBalance, useSignMessage } from '@qora/vue'
const account = useAccount()
const { data: balance } = useBalance()
const { signMessage } = useSignMessage()
</script>

<template>
  <qora-button v-if="!account.isConnected" />
  <button v-else @click="signMessage({ message: 'gm' })">
    {{ account.address }} · {{ balance?.formatted }} {{ balance?.symbol }}
  </button>
</template>
```

In Vue, mark the qora tags as custom elements: `vue({ template: { compilerOptions: { isCustomElement: (t) => t.startsWith('qora-') } } })` in `vite.config.ts`.

### Svelte

```svelte
<script>
  import { createQoraStores } from '@qora/svelte'
  import { config } from './qora'
  const { account, balance, signMessage } = createQoraStores(config)
</script>

{#if $account.isConnected}
  <button on:click={() => signMessage('gm')}>{$account.address} · {$balance?.formatted}</button>
{:else}
  <qora-button />
{/if}
```

More: contract reads and writes, SIWE, ENS, EIP-5792 calls and smart accounts are covered in each [package README](#packages) and in the [example app](examples/react-app).

## Packages

| Package | What it does | Size¹ | npm | GitHub Packages | Source |
| --- | --- | --- | --- | --- | --- |
| `@qora/core` | Config store, events, storage + auto-reconnect, chains, injected/EIP-6963, every action, ENS with CCIP-Read, extension interfaces | 9.2 kB minimal · 31 kB all | [npm](https://www.npmjs.com/package/@qora/core) | [gh](https://github.com/foisalislambd/qora/pkgs/npm/core) | [packages/core](packages/core) |
| `@qora/utils` | Hex, keccak, EIP-55, units, ABI, EIP-712/191, recovery, SIWE, RLP, EIP-7702, local accounts, transports, ENSIP-15 | 22 kB · ensip15 18 kB | [npm](https://www.npmjs.com/package/@qora/utils) | [gh](https://github.com/foisalislambd/qora/pkgs/npm/utils) | [packages/utils](packages/utils) |
| `@qora/walletconnect` | From-scratch WalletConnect v2: crypto, relay client, Sign engine (dApp and wallet), one-click auth, Link Mode, Verify, EIP-1193 provider | 37.7 kB | [npm](https://www.npmjs.com/package/@qora/walletconnect) | [gh](https://github.com/foisalislambd/qora/pkgs/npm/walletconnect) | [packages/walletconnect](packages/walletconnect) |
| `@qora/connectors` | `walletConnect()`, `coinbaseWallet()` (extension + Smart Wallet), `safe()` | 38.8 kB with WC · 8 kB Coinbase | [npm](https://www.npmjs.com/package/@qora/connectors) | [gh](https://github.com/foisalislambd/qora/pkgs/npm/connectors) | [packages/connectors](packages/connectors) |
| `@qora/smart-account` | ERC-4337 (v0.6 to v0.9), bundler and paymaster clients, SimpleAccount, Simple7702Account, type-4 transactions | 23.9 kB | [npm](https://www.npmjs.com/package/@qora/smart-account) | [gh](https://github.com/foisalislambd/qora/pkgs/npm/smart-account) | [packages/smart-account](packages/smart-account) |
| `@qora/ui` | `<qora-modal>` / `<qora-button>`, QR encoder, themes, i18n, headless controller, wallet logos | 20.6 kB | [npm](https://www.npmjs.com/package/@qora/ui) | [gh](https://github.com/foisalislambd/qora/pkgs/npm/ui) | [packages/ui](packages/ui) |
| `@qora/react` | React hooks: `useAccount`, `useConnect`, `useBalance`, `useSignMessage`, `useWriteContract`, `useSendCalls`… | 1.5 kB minimal · 26 kB all | [npm](https://www.npmjs.com/package/@qora/react) | [gh](https://github.com/foisalislambd/qora/pkgs/npm/react) | [packages/react](packages/react) |
| `@qora/vue` | Vue composables and `QoraPlugin` | 9.5 kB | [npm](https://www.npmjs.com/package/@qora/vue) | [gh](https://github.com/foisalislambd/qora/pkgs/npm/vue) | [packages/vue](packages/vue) |
| `@qora/svelte` | Svelte stores (no runtime dependency on `svelte`) | 7.7 kB | [npm](https://www.npmjs.com/package/@qora/svelte) | [gh](https://github.com/foisalislambd/qora/pkgs/npm/svelte) | [packages/svelte](packages/svelte) |
| `@qora/solana` | Solana wallets via the Wallet Standard | 1.7 kB | [npm](https://www.npmjs.com/package/@qora/solana) | [gh](https://github.com/foisalislambd/qora/pkgs/npm/solana) | [packages/solana](packages/solana) |
| `@qora/registry` | Wallet metadata (rdns, deep links, logo ids) and a remote loader | 2.8 kB | [npm](https://www.npmjs.com/package/@qora/registry) | [gh](https://github.com/foisalislambd/qora/pkgs/npm/registry) | [packages/registry](packages/registry) |
| `@qora/relay` | Self-hostable WalletConnect relay: store-and-forward, Redis cluster, health and metrics, Docker | server | [npm](https://www.npmjs.com/package/@qora/relay) | [gh](https://github.com/foisalislambd/qora/pkgs/npm/relay) | [packages/relay](packages/relay) |

¹ From `pnpm size`: minified + brotli, including dependencies. Adapters exclude their framework. Budgets are enforced in CI.

## Relay (Docker)

Mobile wallets such as MetaMask, Trust and Rainbow only use the WalletConnect network relay, so qora uses `wss://relay.walletconnect.org` by default. `@qora/relay` is for your own wallet app, private deployments and tests.

```bash
# single node
docker build -f packages/relay/Dockerfile -t qora-relay .
docker run -p 8787:8787 -e PROJECT_IDS=my-app qora-relay

# cluster: Redis + 2 relay nodes + Caddy load balancer on :8080
docker compose -f packages/relay/docker-compose.yml up

# or without Docker
npx @qora/relay        # ws://localhost:8787
```

```ts
walletConnect({ projectId: 'my-app', relayUrl: 'wss://relay.example.com' })
```

It exposes `/health`, `/ready` and Prometheus `/metrics`. Configuration is through environment variables (`PORT`, `PROJECT_IDS`, `REQUIRE_AUTH`, `REDIS_URL`, `METRICS_TOKEN`, `MAX_CONNECTIONS`…). See [packages/relay](packages/relay).

## Screenshots

Captured in headless Chrome from the [example app](examples/react-app) with an EIP-6963 mock wallet (`node scripts/screenshots.mjs`).

| Connect modal (light) | Connect modal (dark) | Every wallet, official logos |
| :---: | :---: | :---: |
| <img src="docs/screenshots/01-connect-modal-light.png" alt="connect modal, light" width="280"> | <img src="docs/screenshots/02-connect-modal-dark.png" alt="connect modal, dark" width="280"> | <img src="docs/screenshots/03-wallet-list-icons.png" alt="wallet list with logos" width="280"> |
| **WalletConnect QR** | **Connected: ENS, balance, chains** | **Account modal** |
| <img src="docs/screenshots/04-walletconnect-qr.png" alt="WalletConnect QR" width="280"> | <img src="docs/screenshots/06-connected-account.png" alt="connected dashboard" width="280"> | <img src="docs/screenshots/07-account-modal.png" alt="account modal" width="280"> |
| **Sign message + recover** | **Mobile bottom sheet** | **Bangla locale** |
| <img src="docs/screenshots/09-sign-message.png" alt="sign message" width="280"> | <img src="docs/screenshots/10-mobile-modal.png" alt="mobile modal" width="200"> | <img src="docs/screenshots/13-bangla-connected.png" alt="Bangla UI" width="280"> |

## Architecture

```mermaid
flowchart TB
  subgraph App["Your app"]
    FW["React · Vue · Svelte adapters"]
    UI["@qora/ui<br/>qora-modal · qora-button · headless"]
  end
  CORE["@qora/core<br/>config store · events · storage · actions · ENS + CCIP-Read"]
  FW --> CORE
  UI --> CORE
  UI --> REG["@qora/registry<br/>wallet metadata + logos"]
  CORE --> INJ["injected / EIP-6963"]
  CORE --> CONN["@qora/connectors<br/>walletConnect · coinbaseWallet · safe"]
  CONN --> WC["@qora/walletconnect<br/>X25519 · ChaCha20-Poly1305 · Sign engine · auth · Verify"]
  WC -- "wss: irn_publish / irn_subscribe" --> RELAY{{"relay.walletconnect.org<br/>or @qora/relay"}}
  RELAY --> MOBILE["Mobile wallets"]
  CORE -- "JSON-RPC reads" --> RPC[("Chain RPC")]
  SA["@qora/smart-account<br/>ERC-4337 · EIP-7702"] --> UTILS
  CORE --> UTILS["@qora/utils<br/>ABI · EIP-712 · RLP · SIWE · ENSIP-15"]
  WC --> UTILS
  UTILS --> NOBLE["@noble/hashes · curves · ciphers"]
```

- **Reads** (balances, contracts, ENS, receipts) go to per-chain JSON-RPC transports (`http()` with batching and retries, `fallback()`). **Wallet requests** (sign, send, switch chain) go to the active connector's EIP-1193 provider.
- **Connectors are plugins**: implement `ConnectorImpl` (`packages/core/src/types.ts`) and pass it to `createConfig`.
- **Sessions persist** (localStorage, cookie or custom storage) and reconnect automatically on load.

The full write-up is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). What is finished and what is not is in [docs/STATUS.md](docs/STATUS.md).

## Development

```bash
pnpm install
pnpm build          # all packages (ESM + d.ts)
pnpm check          # build, typecheck, lint, format, tests, size
pnpm test           # unit + integration (dApp ↔ wallet over our relay, 2-node Redis cluster)
pnpm test:live      # opt-in: real Reown relay (needs REOWN_PROJECT_ID), ENS mainnet, LI.FI
pnpm --filter qora-example-react dev
```

## Releasing

Every `@qora/*` package shares one version, set in [`VERSION.md`](VERSION.md).

1. Change the first line of `VERSION.md` to the new version (for example `0.2.0`).
2. Write release notes below it (optional).
3. Commit and push to `main`.

GitHub Actions ([`release.yml`](.github/workflows/release.yml)) then builds and tests, publishes to **npm** with Trusted Publishing and provenance, publishes to **GitHub Packages**, and creates the `v0.2.0` tag and GitHub release. If the version is not higher than the last release, it does nothing. Details are in [CONTRIBUTING.md](CONTRIBUTING.md#releases).

## Roadmap

Next up: verifying real mobile wallets and the live Coinbase Smart Wallet, a documentation site, transaction toasts, live bundler tests, and a third-party audit before 1.0. See [ROADMAP.md](ROADMAP.md).

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md), then open an [issue](https://github.com/foisalislambd/qora/issues) or a pull request. [GOVERNANCE.md](GOVERNANCE.md) explains how decisions are made and [SUPPORT.md](SUPPORT.md) where to get help. Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © Foisal Islam. Wallet logos are trademarks of their owners. They are loaded from the WalletConnect explorer CDN at runtime and are not redistributed.

## Links

- npm: [npmjs.com/org/qora](https://www.npmjs.com/org/qora)
- GitHub Packages: [github.com/foisalislambd?tab=packages&repo_name=qora](https://github.com/foisalislambd?tab=packages&repo_name=qora)
- Releases: [github.com/foisalislambd/qora/releases](https://github.com/foisalislambd/qora/releases)
- Changelog: [CHANGELOG.md](CHANGELOG.md) · Citation: [CITATION.cff](CITATION.cff) · Authors: [AUTHORS.md](AUTHORS.md)
- Specs: [WalletConnect](https://specs.walletconnect.com) · [EIP-6963](https://eips.ethereum.org/EIPS/eip-6963) · [EIP-3668](https://eips.ethereum.org/EIPS/eip-3668) · [ENSIP-15](https://docs.ens.domains/ensip/15) · [ERC-4337](https://eips.ethereum.org/EIPS/eip-4337) · [EIP-7702](https://eips.ethereum.org/EIPS/eip-7702)

## Star history

[![Star History Chart](https://api.star-history.com/svg?repos=foisalislambd/qora&type=Date)](https://star-history.com/#foisalislambd/qora&Date)
