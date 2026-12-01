<div align="center">

<a href="https://github.com/foisalislambd/qora"><img src="https://raw.githubusercontent.com/foisalislambd/qora/main/assets/logo.svg" alt="qora" width="64"></a>

# @qora/connectors

Wallet connectors for qora: WalletConnect, Coinbase Wallet (extension and Smart Wallet) and Safe.

[![npm](https://img.shields.io/npm/v/@qora/connectors?color=5b5bf7)](https://www.npmjs.com/package/@qora/connectors)
[![downloads](https://img.shields.io/npm/dm/@qora/connectors?color=00b3ff)](https://www.npmjs.com/package/@qora/connectors)
[![license](https://img.shields.io/github/license/foisalislambd/qora)](https://github.com/foisalislambd/qora/blob/main/LICENSE)

Part of [qora](https://github.com/foisalislambd/qora), the lightweight wallet connection toolkit.

</div>

## Install

```bash
# npm
pnpm add @qora/connectors

# GitHub Packages (same build as @foisalislambd/connectors; needs @foisalislambd:registry=https://npm.pkg.github.com in .npmrc)
pnpm add @foisalislambd/connectors
```

## Usage

```ts
import { walletConnect, coinbaseWallet, safe, injected } from '@qora/connectors'

createConfig({
  chains,
  connectors: [
    injected(),                                        // window.ethereum + EIP-6963 wallets
    walletConnect({ projectId, relayUrl /* optional */ }), // own WC v2 client; emits message { type: 'display_uri' }
    coinbaseWallet(),                                  // extension / in-app browser
    safe(),                                            // when running as a Safe App (iframe)
  ],
})
```

`walletConnect` options: `projectId` (free at dashboard.reown.com), `relayUrl` (default `wss://relay.walletconnect.org`, point at `@qora/relay` for your own wallet), `metadata`, `storage`, `requiredChains`.

## Coinbase Wallet and Smart Wallet

`coinbaseWallet({ appName, appLogoUrl, preference })` uses the Coinbase Wallet extension or in-app browser when one is present. Otherwise it opens the **Coinbase Smart Wallet** (passkey) popup at `keys.coinbase.com`. qora implements that popup protocol itself:

- ECDH P-256 key exchange, then AES-256-GCM, all through WebCrypto;
- handshake, `eth_requestAccounts`, then encrypted requests;
- session persisted in storage.

`preference`: `'all'` (default) | `'smartWalletOnly'` | `'eoaOnly'`.

The popup has to be opened from a user gesture (a click). Like every popup flow, it cannot be tested headlessly against the real keys.coinbase.com. The tests use a protocol-faithful fake popup.

## Links

- [qora on GitHub](https://github.com/foisalislambd/qora) · [documentation](https://github.com/foisalislambd/qora#readme) · [architecture](https://github.com/foisalislambd/qora/blob/main/docs/ARCHITECTURE.md)
- [npm](https://www.npmjs.com/package/@qora/connectors) · [GitHub Packages](https://github.com/foisalislambd/qora/pkgs/npm/connectors) · [source](https://github.com/foisalislambd/qora/tree/main/packages/connectors)
- [Changelog](https://github.com/foisalislambd/qora/blob/main/CHANGELOG.md) · [Issues](https://github.com/foisalislambd/qora/issues) · [Security](https://github.com/foisalislambd/qora/blob/main/SECURITY.md)

## License

[MIT](https://github.com/foisalislambd/qora/blob/main/LICENSE)
