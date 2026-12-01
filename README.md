# qora

**qora** is a lightweight, all‑in‑one wallet connection toolkit for web3 apps — an open alternative to Reown AppKit / RainbowKit, written **from scratch** in TypeScript.

- **Own WalletConnect v2 implementation** — pairing URIs, X25519 + HKDF + ChaCha20‑Poly1305 envelopes, did:key/JWT relay auth, relay WebSocket client, full session lifecycle. No `@walletconnect/*` or `@reown/*` code.
- **Every wallet**: injected extensions via **EIP‑6963** auto‑discovery, **mobile wallets** via WalletConnect (QR + deep links), Coinbase Wallet, Safe Apps, Solana via the **Wallet Standard**.
- **Tiny & tree‑shakable**: the minimal core (config + injected + connect + account) is **~7.8 kB** min+brotli. Every package is ESM with `sideEffects: false`.
- **Only three runtime dependencies**, all audited & zero‑dep: `@noble/hashes`, `@noble/curves`, `@noble/ciphers` (we never hand‑roll crypto).
- **Framework‑agnostic** core + Web Component UI, with React, Vue and Svelte adapters, and a headless mode.
- **Self‑hostable relay** (`@qora/relay`) for the day you ship your own wallet.

![connect modal](docs/modal.png)

## Packages

| Package | What it does | Size¹ |
| --- | --- | --- |
| [`@qora/core`](packages/core) | Store, typed events, storage + auto‑reconnect, chain registry, injected/EIP‑6963 & mock connectors, all actions | 7.8 kB minimal / 27 kB all |
| [`@qora/utils`](packages/utils) | hex/bytes, keccak256, EIP‑55, units, ABI encode/decode + human‑readable ABI, EIP‑712, EIP‑191, signature recovery, SIWE (EIP‑4361), ENS namehash, JSON‑RPC transport (batch/retry/fallback) | 21 kB all |
| [`@qora/walletconnect`](packages/walletconnect) | From‑scratch WalletConnect v2: crypto envelopes, URI, did:key JWT, relay client, Sign engine (dApp **and** wallet roles), EIP‑1193 provider | 25 kB |
| [`@qora/connectors`](packages/connectors) | `walletConnect()`, `coinbaseWallet()`, `safe()` (+ re‑exports `injected`, `mock`) | 28 kB with WC |
| [`@qora/ui`](packages/ui) | `<qora-modal>` and `<qora-button>` Web Components, own QR generator, themes, i18n (en/bn/es/hi/zh), headless controller | 17.6 kB |
| [`@qora/react`](packages/react) | Hooks: `useAccount`, `useConnect`, `useBalance`, `useSignMessage`, `useWriteContract`, `useSendCalls`, `useSignIn`… | 1.3 kB minimal |
| [`@qora/vue`](packages/vue) | Composables + `QoraPlugin` | 7.9 kB |
| [`@qora/svelte`](packages/svelte) | Svelte stores (`account`, `chainId`, `balance`) | 6.4 kB |
| [`@qora/solana`](packages/solana) | Solana via Wallet Standard: discover, connect, sign message/tx, sign & send | 1.7 kB |
| [`@qora/registry`](packages/registry) | Wallet metadata JSON (rdns, deep links, downloads) + remote loader | 1.5 kB |
| [`@qora/relay`](packages/relay) | Zero‑dep Node WebSocket relay compatible with our client (store‑and‑forward, TTL, rate limiting) + Dockerfile | server |

¹ `pnpm size` — minified + brotli, including dependencies (adapters exclude their framework).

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
pnpm test           # vitest: known-answer crypto vectors, ABI/EIP-712 vectors, QR decoded by jsQR, WC end-to-end via our relay
pnpm size           # size-limit report
pnpm build:example  # examples/react-app (Vite + React)
pnpm --filter qora-example-react dev
pnpm --filter @qora/relay start   # local relay on ws://localhost:8787
```

Releases use [changesets](https://github.com/changesets/changesets) (`pnpm changeset`, `pnpm version-packages`). Packages are not published yet.

## Status

See [docs/STATUS.md](docs/STATUS.md) for what is complete, what is partial, and the roadmap.

## License

MIT
