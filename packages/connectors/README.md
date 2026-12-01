# @qora/connectors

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
