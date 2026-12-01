import { type Address, getAddress } from './address.js'

/** EIP-4361 Sign-In with Ethereum message fields. */
export interface SiweMessage {
  domain: string
  address: Address
  statement?: string
  uri: string
  version?: '1'
  chainId: number
  nonce: string
  issuedAt?: Date
  expirationTime?: Date
  notBefore?: Date
  requestId?: string
  resources?: string[]
  scheme?: string
}

const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'

/** Random alphanumeric nonce (≥ 8 chars per EIP-4361). */
export function generateSiweNonce(length = 16): string {
  const b = globalThis.crypto.getRandomValues(new Uint8Array(length))
  return Array.from(b, (x) => ALNUM[x % ALNUM.length]).join('')
}

export function createSiweMessage(m: SiweMessage): string {
  const origin = m.scheme ? `${m.scheme}://${m.domain}` : m.domain
  const lines = [`${origin} wants you to sign in with your Ethereum account:`, getAddress(m.address), '']
  if (m.statement) {
    if (m.statement.includes('\n')) throw new Error('SIWE statement must not contain newlines')
    lines.push(m.statement, '')
  }
  lines.push(
    `URI: ${m.uri}`,
    `Version: ${m.version ?? '1'}`,
    `Chain ID: ${m.chainId}`,
    `Nonce: ${m.nonce}`,
    `Issued At: ${(m.issuedAt ?? new Date()).toISOString()}`,
  )
  if (m.expirationTime) lines.push(`Expiration Time: ${m.expirationTime.toISOString()}`)
  if (m.notBefore) lines.push(`Not Before: ${m.notBefore.toISOString()}`)
  if (m.requestId) lines.push(`Request ID: ${m.requestId}`)
  if (m.resources?.length) lines.push('Resources:', ...m.resources.map((r) => `- ${r}`))
  return lines.join('\n')
}

export function parseSiweMessage(message: string): SiweMessage {
  const lines = message.split('\n')
  const head = /^(?:([a-zA-Z][a-zA-Z0-9+.-]*):\/\/)?(\S+) wants you to sign in with your Ethereum account:$/.exec(lines[0] ?? '')
  if (!head) throw new Error('Invalid SIWE message header')
  const out: Partial<SiweMessage> & Record<string, unknown> = { domain: head[2]!, address: lines[1] as Address }
  if (head[1]) out.scheme = head[1]
  let i = 3
  if (lines[i] && !lines[i]!.startsWith('URI: ')) {
    out.statement = lines[i]
    i += 2
  }
  const map: Record<string, string> = {
    URI: 'uri',
    Version: 'version',
    'Chain ID': 'chainId',
    Nonce: 'nonce',
    'Issued At': 'issuedAt',
    'Expiration Time': 'expirationTime',
    'Not Before': 'notBefore',
    'Request ID': 'requestId',
  }
  for (; i < lines.length; i++) {
    const line = lines[i]!
    if (line === 'Resources:') {
      out.resources = lines.slice(i + 1).map((l) => l.replace(/^- /, ''))
      break
    }
    const idx = line.indexOf(': ')
    const key = map[line.slice(0, idx)]
    if (!key) continue
    const val = line.slice(idx + 2)
    out[key] = key === 'chainId' ? Number(val) : ['issuedAt', 'expirationTime', 'notBefore'].includes(key) ? new Date(val) : val
  }
  return out as SiweMessage
}

/** Validate time bounds, domain and nonce (signature checked separately). */
export function validateSiweMessage(m: SiweMessage, opts: { domain?: string; nonce?: string; address?: string; time?: Date } = {}): boolean {
  const now = opts.time ?? new Date()
  if (m.expirationTime && now >= m.expirationTime) return false
  if (m.notBefore && now < m.notBefore) return false
  if (opts.domain && m.domain !== opts.domain) return false
  if (opts.nonce && m.nonce !== opts.nonce) return false
  if (opts.address && m.address.toLowerCase() !== opts.address.toLowerCase()) return false
  return true
}
