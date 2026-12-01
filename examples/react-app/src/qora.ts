import { createConfig, mainnet, sepolia, base, arbitrum, optimism, polygon, injected } from '@qora/core'
import { walletConnect, coinbaseWallet, safe } from '@qora/connectors'
import { createQora } from '@qora/ui'

const projectId = (import.meta.env.VITE_REOWN_PROJECT_ID || import.meta.env.VITE_WC_PROJECT_ID) as string | undefined
const relayUrl = (import.meta.env.VITE_RELAY_URL as string | undefined) || undefined

export const config = createConfig({
  chains: [mainnet, base, arbitrum, optimism, polygon, sepolia],
  connectors: [
    injected(),
    coinbaseWallet(),
    safe(),
    ...(projectId
      ? [walletConnect({ projectId, relayUrl, metadata: { name: 'qora example', description: 'qora React example', url: location.origin, icons: [] } })]
      : []),
  ],
})

export const qora = createQora({
  config,
  themeMode: 'auto',
  locale: (navigator.language.startsWith('bn') ? 'bn' : 'en'),
  featuredWalletIds: ['metamask', 'trust', 'rainbow', 'coinbase'],
  themeVariables: { '--qora-accent': '#5b5bf7' },
})
