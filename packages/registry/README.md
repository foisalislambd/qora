# @qora/registry

Wallet metadata (`id`, `name`, `rdns`, mobile deep links, download links, supported namespaces) as static JSON (`@qora/registry/wallets.json`), plus `loadRegistry(url)` to merge a remotely hosted list so new wallets can be added without a release.

Deep links are best‑effort and should be verified per wallet before production.

## Wallet logos and licensing

Every entry has an `imageId` (and `explorerId`) taken from the public WalletConnect explorer. `walletImageUrl(entry, { projectId })` turns it into an official logo URL on the explorer CDN, `https://explorer-api.walletconnect.com/v3/logo/{sm|md|lg}/{imageId}?projectId=…`. The CDN serves CORS `*` and caches for a year.

- **Logos are not redistributed.** Wallet logos are trademarks of their owners, and this package does not ship them. They are loaded at runtime from WalletConnect's CDN, which is how AppKit/Web3Modal shows them as well.
- **EIP-6963 extensions supply their own icon.** It is used first, and the UI checks it with `safeImg`.
- **No projectId means no remote logo.** Without one, or with `walletImages: false` in `@qora/ui`, the UI shows a coloured monogram instead and makes no third-party request.
- **Your own icons.** To self-host, set `icon` on an entry (https or data URI) through `loadRegistry`/`mergeWallets`. Only use assets you have permission for, such as a wallet's official press kit.
