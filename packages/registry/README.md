<div align="center">

<a href="https://github.com/foisalislambd/qora"><img src="https://raw.githubusercontent.com/foisalislambd/qora/main/assets/logo.svg" alt="qora" width="64"></a>

# @qora/registry

Wallet metadata for qora: names, rdns, deep links, download links and official logo ids, plus a remote loader.

[![npm](https://img.shields.io/npm/v/@qora/registry?color=5b5bf7)](https://www.npmjs.com/package/@qora/registry)
[![downloads](https://img.shields.io/npm/dm/@qora/registry?color=00b3ff)](https://www.npmjs.com/package/@qora/registry)
[![license](https://img.shields.io/github/license/foisalislambd/qora)](https://github.com/foisalislambd/qora/blob/main/LICENSE)

Part of [qora](https://github.com/foisalislambd/qora), the lightweight wallet connection toolkit.

</div>

## Install

```bash
# npm
pnpm add @qora/registry

# GitHub Packages (same build as @foisalislambd/registry; needs @foisalislambd:registry=https://npm.pkg.github.com in .npmrc)
pnpm add @foisalislambd/registry
```

## Usage

Wallet metadata (`id`, `name`, `rdns`, mobile deep links, download links, supported namespaces) as static JSON (`@qora/registry/wallets.json`), plus `loadRegistry(url)` to merge a remotely hosted list so new wallets can be added without a release.

Deep links are best‑effort and should be verified per wallet before production.

## Wallet logos and licensing

Every entry has an `imageId` (and `explorerId`) taken from the public WalletConnect explorer. `walletImageUrl(entry, { projectId })` turns it into an official logo URL on the explorer CDN, `https://explorer-api.walletconnect.com/v3/logo/{sm|md|lg}/{imageId}?projectId=…`. The CDN serves CORS `*` and caches for a year.

- **Logos are not redistributed.** Wallet logos are trademarks of their owners, and this package does not ship them. They are loaded at runtime from WalletConnect's CDN, which is how AppKit/Web3Modal shows them as well.
- **EIP-6963 extensions supply their own icon.** It is used first, and the UI checks it with `safeImg`.
- **No projectId means no remote logo.** Without one, or with `walletImages: false` in `@qora/ui`, the UI shows a coloured monogram instead and makes no third-party request.
- **Your own icons.** To self-host, set `icon` on an entry (https or data URI) through `loadRegistry`/`mergeWallets`. Only use assets you have permission for, such as a wallet's official press kit.

## Links

- [qora on GitHub](https://github.com/foisalislambd/qora) · [documentation](https://github.com/foisalislambd/qora#readme) · [architecture](https://github.com/foisalislambd/qora/blob/main/docs/ARCHITECTURE.md)
- [npm](https://www.npmjs.com/package/@qora/registry) · [GitHub Packages](https://github.com/foisalislambd/qora/pkgs/npm/registry) · [source](https://github.com/foisalislambd/qora/tree/main/packages/registry)
- [Changelog](https://github.com/foisalislambd/qora/blob/main/CHANGELOG.md) · [Issues](https://github.com/foisalislambd/qora/issues) · [Security](https://github.com/foisalislambd/qora/blob/main/SECURITY.md)

## License

[MIT](https://github.com/foisalislambd/qora/blob/main/LICENSE)
