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
