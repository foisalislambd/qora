export interface PairingUri {
  protocol: 'wc'
  topic: string
  version: number
  symKey: string
  relay: { protocol: string; data?: string }
  expiryTimestamp?: number
  methods?: string[]
}

/** Build `wc:{topic}@2?relay-protocol=irn&symKey=…&expiryTimestamp=…`. */
export function formatUri(p: Omit<PairingUri, 'protocol' | 'version'> & { version?: number }): string {
  const q = new URLSearchParams()
  if (p.expiryTimestamp) q.set('expiryTimestamp', String(p.expiryTimestamp))
  q.set('relay-protocol', p.relay.protocol)
  if (p.relay.data) q.set('relay-data', p.relay.data)
  q.set('symKey', p.symKey)
  if (p.methods?.length) q.set('methods', p.methods.join(','))
  return `wc:${p.topic}@${p.version ?? 2}?${q.toString()}`
}

/** Parse a WalletConnect v2 pairing URI. Throws on malformed input. */
export function parseUri(uri: string): PairingUri {
  const s = uri.trim().replace(/^wc:\/\//, 'wc:')
  const m = /^wc:([0-9a-fA-F]+)@(\d+)\?(.+)$/.exec(s)
  if (!m) throw new Error(`Invalid WalletConnect URI: ${uri}`)
  const [, topic, version, query] = m as unknown as [string, string, string, string]
  const q = new URLSearchParams(query)
  const symKey = q.get('symKey')
  const relayProtocol = q.get('relay-protocol')
  if (!symKey || !/^[0-9a-fA-F]{64}$/.test(symKey)) throw new Error('Invalid WalletConnect URI: missing/invalid symKey')
  if (!relayProtocol) throw new Error('Invalid WalletConnect URI: missing relay-protocol')
  if (Number(version) !== 2) throw new Error(`Unsupported WalletConnect version ${version}`)
  const out: PairingUri = { protocol: 'wc', topic, version: Number(version), symKey, relay: { protocol: relayProtocol } }
  const data = q.get('relay-data')
  if (data) out.relay.data = data
  const exp = q.get('expiryTimestamp')
  if (exp) out.expiryTimestamp = Number(exp)
  const methods = q.get('methods')
  if (methods)
    out.methods = methods
      .replace(/^\[|\]$/g, '')
      .split(',')
      .filter(Boolean)
  return out
}

export interface WalletLinks {
  native?: string
  universal?: string
}

/** Mobile deep link for a wallet: `{native}wc?uri=…` or `{universal}/wc?uri=…`. */
export function formatDeepLink(links: WalletLinks, uri: string, prefer: 'native' | 'universal' = 'universal'): string | undefined {
  const enc = encodeURIComponent(uri)
  const native = links.native
    ? /^[a-zA-Z][\w+.-]*:\/\/.+/.test(links.native)
      ? links.native.replace(/\/*$/, '/')
      : `${links.native.replace(/[:/]+$/, '')}://`
    : undefined
  const universal = links.universal?.replace(/\/+$/, '')
  if (prefer === 'universal' && universal) return `${universal}/wc?uri=${enc}`
  if (native) return `${native}wc?uri=${enc}`
  if (universal) return `${universal}/wc?uri=${enc}`
  return undefined
}

/** Link Mode: `{universalLink}?wc_ev={envelope}&topic={topic}` (envelope is base64url). */
export const formatLinkModeUrl = (universalLink: string, topic: string, envelope: string): string =>
  `${universalLink}${universalLink.includes('?') ? '&' : '?'}wc_ev=${envelope}&topic=${topic}`

export function parseLinkModeUrl(url: string): { topic: string; message: string } | undefined {
  try {
    const u = new URL(url)
    const message = u.searchParams.get('wc_ev')
    const topic = u.searchParams.get('topic')
    return message && topic ? { topic, message: message.replace(/ /g, '+') } : undefined
  } catch {
    return undefined
  }
}
