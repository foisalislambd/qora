# @qora/ui

Framework‑agnostic Web Components: `<qora-modal>` and `<qora-button>`.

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
