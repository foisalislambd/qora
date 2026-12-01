import { createConfig, mainnet, sepolia, base, arbitrum, optimism, polygon, injected } from '@qora/core'
import { walletConnect, coinbaseWallet, safe } from '@qora/connectors'
import { createQora } from '@qora/ui'

// Read from the environment at build/dev time only (VITE_REOWN_PROJECT_ID in examples/react-app/.env, gitignored).
const projectId = (import.meta.env.VITE_REOWN_PROJECT_ID || import.meta.env.VITE_WC_PROJECT_ID) as string | undefined
const relayUrl = (import.meta.env.VITE_RELAY_URL as string | undefined) || undefined

/** Brand-ish colours for the chain switcher dots (no third-party logos bundled). */
export const chainColors: Record<number, string> = {
  1: '#627eea',
  8453: '#0052ff',
  42161: '#28a0f0',
  10: '#ff0420',
  137: '#8247e5',
  11155111: '#a0a3b1',
}

const dot = (c: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="12" fill="${c}"/></svg>`)}`
const withIcon = <T extends { id: number }>(c: T) => ({ ...c, iconUrl: dot(chainColors[c.id] ?? '#888') })

export const config = createConfig({
  chains: [withIcon(mainnet), withIcon(base), withIcon(arbitrum), withIcon(optimism), withIcon(polygon), withIcon(sepolia)],
  connectors: [
    injected(),
    coinbaseWallet({ appName: 'qora demo' }),
    safe(),
    ...(projectId
      ? [
          walletConnect({
            projectId,
            relayUrl,
            metadata: { name: 'qora demo', description: 'qora React example', url: location.origin, icons: [`${location.origin}/favicon.svg`] },
          }),
        ]
      : []),
  ],
})

export const qora = createQora({
  config,
  themeMode: 'auto',
  featuredWalletIds: ['metamask', 'trust', 'rainbow', 'coinbase'],
  themeVariables: { '--qora-accent': '#5b5bf7' },
})
