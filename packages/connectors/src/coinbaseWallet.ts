import { createConnector, injected, type CreateConnectorFn, type EIP1193Provider } from '@qora/core'
import { CoinbaseSmartWalletProvider, type SmartWalletCommunicator, type SmartWalletPreference } from './coinbaseSmartWallet.js'

export interface CoinbaseWalletOptions {
  appName?: string
  appLogoUrl?: string
  /** `all` (default) · `smartWalletOnly` (passkey smart wallet popup) · `eoaOnly` (extension / mobile app only). */
  preference?: SmartWalletPreference['options'] | SmartWalletPreference
  /** Override the keys URL (e.g. `https://keys-dev.coinbase.com/connect`). */
  keysUrl?: string
  /** @internal test transport */
  communicator?: SmartWalletCommunicator
}

const ICON =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA0OCA0OCI+PHJlY3Qgd2lkdGg9IjQ4IiBoZWlnaHQ9IjQ4IiByeD0iMTIiIGZpbGw9IiMwMDUyZmYiLz48Y2lyY2xlIGN4PSIyNCIgY3k9IjI0IiByPSIxNCIgZmlsbD0iI2ZmZiIvPjxyZWN0IHg9IjE5IiB5PSIxOSIgd2lkdGg9IjEwIiBoZWlnaHQ9IjEwIiByeD0iMiIgZmlsbD0iIzAwNTJmZiIvPjwvc3ZnPg=='

function extensionProvider(): EIP1193Provider | undefined {
  if (typeof window === 'undefined') return undefined
  const w = window as any
  if (w.coinbaseWalletExtension) return w.coinbaseWalletExtension
  const eth = w.ethereum
  const list = eth?.providers?.length ? eth.providers : eth ? [eth] : []
  return list.find((p: any) => p.isCoinbaseWallet && !p.isCoinbaseSmartWallet)
}

/**
 * Coinbase Wallet: uses the browser extension / in-app browser when present, otherwise the
 * Coinbase Smart Wallet popup (keys.coinbase.com, passkeys) via qora's own implementation of
 * the SCW protocol. With `preference: 'eoaOnly'` and no extension, use WalletConnect instead.
 */
export function coinbaseWallet(opts: CoinbaseWalletOptions = {}): CreateConnectorFn {
  const preference: SmartWalletPreference = typeof opts.preference === 'object' ? opts.preference : { options: opts.preference ?? 'all' }
  return createConnector((ctx) => {
    let smart: CoinbaseSmartWalletProvider | undefined
    const getSmart = () =>
      (smart ??= new CoinbaseSmartWalletProvider({
        metadata: {
          appName: opts.appName ?? (typeof document !== 'undefined' ? document.title || 'dApp' : 'dApp'),
          appLogoUrl: opts.appLogoUrl ?? null,
          appChainIds: ctx.chains.map((c) => c.id),
        },
        preference,
        keysUrl: opts.keysUrl,
        communicator: opts.communicator,
        rpcMap: Object.fromEntries(ctx.chains.map((c) => [c.id, c.rpcUrls.default.http[0]!])),
      }) as unknown as CoinbaseSmartWalletProvider)
    const pick = (): EIP1193Provider | undefined => {
      const ext = preference.options === 'smartWalletOnly' ? undefined : extensionProvider()
      if (ext) return ext
      if (preference.options === 'eoaOnly' || typeof window === 'undefined') return opts.communicator ? (getSmart() as unknown as EIP1193Provider) : undefined
      return getSmart() as unknown as EIP1193Provider
    }
    const base = injected({ target: { id: 'coinbaseWalletSDK', rdns: 'com.coinbase.wallet', name: 'Coinbase Wallet', icon: ICON, provider: pick } })(ctx)
    const baseDisconnect = base.disconnect.bind(base)
    Object.defineProperties(base, {
      type: { value: 'coinbaseWallet', enumerable: true },
      // true only with the extension; the Smart Wallet popup works in any browser.
      installed: { get: () => !!extensionProvider(), enumerable: true },
      ready: { get: () => !!pick(), enumerable: true },
    })
    base.disconnect = async () => {
      await smart?.disconnect().catch(() => {})
      await baseDisconnect()
    }
    return base
  })
}

export { CoinbaseSmartWalletProvider }
