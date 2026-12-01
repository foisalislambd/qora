/**
 * Fiat on-ramp — a pluggable interface. Every regulated on-ramp (Coinbase Onramp, MoonPay, Transak,
 * Ramp, Stripe…) requires your own account with them, and most now require a server-side signed
 * URL or session token, so qora only standardises the client side.
 */
import type { Address } from '@qora/utils'
import { QoraError } from '../errors.js'

export interface OnrampParams {
  address: Address
  chainId: number
  /** Asset symbol, e.g. 'ETH', 'USDC'. */
  asset?: string
  fiatAmount?: number
  fiatCurrency?: string
  redirectUrl?: string
}

export interface OnrampProvider {
  id: string
  name: string
  icon?: string
  /** Return the widget URL. Call your backend here to sign it / mint a session token. */
  getUrl(p: OnrampParams): Promise<string> | string
  supports?(p: { chainId: number; asset?: string }): boolean
}

/** Open the provider's widget in a popup (falls back to same-tab navigation if blocked). */
export async function openOnramp(provider: OnrampProvider, p: OnrampParams, opts: { width?: number; height?: number } = {}): Promise<Window | null> {
  if (provider.supports && !provider.supports(p)) throw new QoraError(`${provider.name} does not support ${p.asset ?? 'this asset'} on chain ${p.chainId}`)
  const url = await provider.getUrl(p)
  if (!/^https:\/\//.test(url)) throw new QoraError('On-ramp URL must be https')
  if (typeof window === 'undefined') throw new QoraError('openOnramp needs a browser')
  const w = opts.width ?? 460
  const h = opts.height ?? 720
  const left = Math.max(0, (window.screen.width - w) / 2)
  const top = Math.max(0, (window.screen.height - h) / 2)
  const popup = window.open(url, 'qora-onramp', `width=${w},height=${h},left=${left},top=${top}`)
  if (!popup) window.location.href = url
  return popup
}

/**
 * Coinbase Onramp. Coinbase requires a `sessionToken` minted by YOUR server with a CDP API key
 * (https://docs.cdp.coinbase.com/onramp/docs/api-onramp-initializing) — pass a function that fetches it.
 */
export function coinbaseOnramp(opts: { getSessionToken: (p: OnrampParams) => Promise<string> }): OnrampProvider {
  return {
    id: 'coinbase-onramp',
    name: 'Coinbase',
    async getUrl(p) {
      const q = new URLSearchParams({ sessionToken: await opts.getSessionToken(p) })
      if (p.asset) q.set('defaultAsset', p.asset)
      if (p.fiatAmount) q.set('presetFiatAmount', String(p.fiatAmount))
      if (p.fiatCurrency) q.set('fiatCurrency', p.fiatCurrency)
      if (p.redirectUrl) q.set('redirectUrl', p.redirectUrl)
      return `https://pay.coinbase.com/buy/select-asset?${q}`
    },
  }
}
