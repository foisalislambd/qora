<div align="center">

<a href="https://github.com/foisalislambd/qora"><img src="https://raw.githubusercontent.com/foisalislambd/qora/main/assets/logo.svg" alt="qora" width="64"></a>

# @qora/ui

Drop-in Web Components (<code>&lt;qora-modal&gt;</code>, <code>&lt;qora-button&gt;</code>) with themes, i18n, QR codes, official wallet logos and a headless controller.

[![npm](https://img.shields.io/npm/v/@qora/ui?color=5b5bf7)](https://www.npmjs.com/package/@qora/ui)
[![downloads](https://img.shields.io/npm/dm/@qora/ui?color=00b3ff)](https://www.npmjs.com/package/@qora/ui)
[![license](https://img.shields.io/github/license/foisalislambd/qora)](https://github.com/foisalislambd/qora/blob/main/LICENSE)

Part of [qora](https://github.com/foisalislambd/qora), the lightweight wallet connection toolkit.

</div>

## Install

```bash
# npm
pnpm add @qora/ui

# GitHub Packages (same build as @foisalislambd/ui; needs @foisalislambd:registry=https://npm.pkg.github.com in .npmrc)
pnpm add @foisalislambd/ui
```

## Usage

```ts
import { createQora } from '@qora/ui'
const qora = createQora({
  config,
  themeMode: 'auto',                       // 'light' | 'dark' | 'auto'
  themeVariables: { '--qora-accent': '#ff007a', '--qora-radius': '20px' },
  locale: 'bn',                            // en | bn | es | hi | zh | custom Messages
  featuredWalletIds: ['metamask', 'trust'],
  registryUrl: 'https://your.cdn/wallets.json', // optional remote registry
})
qora.open()          // or <qora-button label="Connect" balance="show" network="show"></qora-button>
```

CSS variables: `--qora-accent`, `--qora-accent-fg`, `--qora-bg`, `--qora-fg`, `--qora-muted`, `--qora-border`, `--qora-hover`, `--qora-overlay`, `--qora-radius`, `--qora-radius-sm`, `--qora-font`, `--qora-z`.

**Headless**: `createController(config)` gives you `getWalletOptions()`, `connectWallet(option)` and a subscribable state (`view`, `uri`, `error`) to build any UI.

**QR**: `qrSvg(text, { dots, image, ecc })` / `createQr(text)` — own encoder (byte mode, versions 1‑40, all ECC levels).

**Wallet logos**: official logos are hot-linked from the WalletConnect explorer CDN, using the WalletConnect connector's `projectId` (or `walletImages: { projectId }`). `walletImages: false` shows monograms only and makes no third-party request. Installed EIP-6963 wallets always use the icon they announce, after a safe-URL check.

```ts
createQora({ config, walletImages: { size: 'md' } })
```

## Links

- [qora on GitHub](https://github.com/foisalislambd/qora) · [documentation](https://github.com/foisalislambd/qora#readme) · [architecture](https://github.com/foisalislambd/qora/blob/main/docs/ARCHITECTURE.md)
- [npm](https://www.npmjs.com/package/@qora/ui) · [GitHub Packages](https://github.com/foisalislambd/qora/pkgs/npm/ui) · [source](https://github.com/foisalislambd/qora/tree/main/packages/ui)
- [Changelog](https://github.com/foisalislambd/qora/blob/main/CHANGELOG.md) · [Issues](https://github.com/foisalislambd/qora/issues) · [Security](https://github.com/foisalislambd/qora/blob/main/SECURITY.md)

## License

[MIT](https://github.com/foisalislambd/qora/blob/main/LICENSE)
