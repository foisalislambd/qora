import { injected, type CreateConnectorFn } from '@qora/core'

/**
 * Coinbase Wallet. Uses the injected extension / in-app browser (EIP-6963 rdns
 * `com.coinbase.wallet`). On mobile without the extension, use the WalletConnect
 * connector — the UI deep-links to Coinbase Wallet via `cbwallet://wc?uri=`.
 * The Coinbase Smart Wallet popup protocol (keys.coinbase.com) is not implemented yet.
 */
export function coinbaseWallet(): CreateConnectorFn {
  return injected({
    target: {
      id: 'com.coinbase.wallet',
      rdns: 'com.coinbase.wallet',
      name: 'Coinbase Wallet',
      icon: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA0OCA0OCI+PHJlY3Qgd2lkdGg9IjQ4IiBoZWlnaHQ9IjQ4IiByeD0iMTIiIGZpbGw9IiMwMDUyZmYiLz48Y2lyY2xlIGN4PSIyNCIgY3k9IjI0IiByPSIxNCIgZmlsbD0iI2ZmZiIvPjxyZWN0IHg9IjE5IiB5PSIxOSIgd2lkdGg9IjEwIiBoZWlnaHQ9IjEwIiByeD0iMiIgZmlsbD0iIzAwNTJmZiIvPjwvc3ZnPg==',
      provider: () => {
        if (typeof window === 'undefined') return undefined
        const w = window as any
        if (w.coinbaseWalletExtension) return w.coinbaseWalletExtension
        const eth = w.ethereum
        const list = eth?.providers?.length ? eth.providers : eth ? [eth] : []
        return list.find((p: any) => p.isCoinbaseWallet)
      },
    },
  })
}
