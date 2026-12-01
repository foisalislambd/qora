/**
 * One-click auth (`wc_sessionAuthenticate`): CAIP-122 / CACAO objects, SIWE message
 * formatting and ReCaps (EIP-5573) helpers. Interoperable with the reference SDK.
 */
import { type Hex, hashMessage, isAddressEqual, recoverMessageAddress } from '@qora/utils'
import type { SessionNamespaces } from './caip.js'
import type { Metadata } from './types.js'

export interface AuthPayload {
  type?: string
  chains: string[]
  domain: string
  aud: string
  version: string
  nonce: string
  iat: string
  statement?: string
  nbf?: string
  exp?: string
  requestId?: string
  resources?: string[]
}

export interface AuthenticateParams {
  chains: string[]
  domain: string
  /** Absolute URI the user signs in to (SIWE `URI:`). */
  uri: string
  nonce: string
  statement?: string
  type?: string
  nbf?: string
  exp?: string
  requestId?: string
  resources?: string[]
  /** Methods to pre-authorise via a ReCap (EIP-5573); granted methods become session methods. */
  methods?: string[]
  /** Request expiry in seconds (min 3600). */
  expiry?: number
}

export interface CacaoSignature {
  t: 'eip191' | 'eip1271' | string
  s: string
  m?: string
}

export interface CacaoPayload extends Omit<AuthPayload, 'chains' | 'type'> {
  iss: string
}

export interface Cacao {
  h: { t: 'caip122' | string }
  p: CacaoPayload
  s: CacaoSignature
}

export interface SessionAuthenticateRequest {
  authPayload: AuthPayload
  requester: { publicKey: string; metadata: Metadata }
  expiryTimestamp: number
}

export interface SessionAuthenticateResult {
  cacaos: Cacao[]
  responder: { publicKey: string; metadata: Metadata }
}

export type Recap = { att: Record<string, Record<string, unknown[]>> }

// ------------------------------------------------------------------ base64 json

function b64encodeJson(v: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(v))
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s)
}
function b64decodeJson(s: string): any {
  const norm = s.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(norm + '='.repeat((4 - (norm.length % 4)) % 4))
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))))
}

// ------------------------------------------------------------------ ReCaps

export function isValidRecap(recap: any): asserts recap is Recap {
  if (!recap || typeof recap !== 'object' || !recap.att || typeof recap.att !== 'object') throw new Error('Invalid ReCap: missing `att`')
  const resources = Object.keys(recap.att)
  if (!resources.length) throw new Error('Invalid ReCap: no resources')
  for (const r of resources) {
    const abilities = recap.att[r]
    if (!abilities || typeof abilities !== 'object' || Array.isArray(abilities) || !Object.keys(abilities).length)
      throw new Error(`Invalid ReCap resource: ${r}`)
    for (const [ab, limits] of Object.entries(abilities)) {
      if (!Array.isArray(limits) || !limits.length || limits.some((l) => typeof l !== 'object')) throw new Error(`Invalid ReCap ability limits: ${ab}`)
    }
  }
}

const sortKeys = (o: Record<string, unknown>) =>
  Object.fromEntries(
    Object.keys(o)
      .sort((a, b) => a.localeCompare(b))
      .map((k) => [k, o[k]]),
  )

export function createRecap(resource: string, ability: string, actions: string[], limits: Record<string, unknown> = {}): Recap {
  const att: Record<string, unknown[]> = {}
  for (const a of [...actions].sort((x, y) => x.localeCompare(y))) att[`${ability}/${a}`] = [limits]
  return { att: { [resource]: att } }
}

export function encodeRecap(recap: Recap): string {
  isValidRecap(recap)
  return `urn:recap:${b64encodeJson(recap).replace(/=/g, '')}`
}

export function decodeRecap(encoded: string): Recap {
  const r = b64decodeJson(encoded.replace('urn:recap:', ''))
  isValidRecap(r)
  return r
}

export const isRecap = (resource?: string): boolean => !!resource && resource.includes('urn:recap:')

/** Per spec the ReCap is always the last resource. */
export function getRecapFromResources(resources?: string[]): string | undefined {
  const last = resources?.[resources.length - 1]
  return isRecap(last) ? last : undefined
}

export function mergeRecaps(a: Recap, b: Recap): Recap {
  isValidRecap(a)
  isValidRecap(b)
  const att: Recap['att'] = {}
  for (const key of [...new Set([...Object.keys(a.att), ...Object.keys(b.att)])].sort((x, y) => x.localeCompare(y))) {
    const actions = [...new Set([...Object.keys(a.att[key] ?? {}), ...Object.keys(b.att[key] ?? {})])].sort((x, y) => x.localeCompare(y))
    att[key] = {}
    for (const act of actions) att[key]![act] = a.att[key]?.[act] ?? b.att[key]![act]!
  }
  return { att }
}

export const mergeEncodedRecaps = (a: string, b: string): string => encodeRecap(mergeRecaps(decodeRecap(a), decodeRecap(b)))

const RECAP_STATEMENT = 'I further authorize the stated URI to perform the following actions on my behalf: '

/** EIP-5573 human-readable statement for a ReCap, appended to the SIWE statement. */
export function formatStatementFromRecap(statement = '', recap: Recap): string {
  isValidRecap(recap)
  if (statement.includes(RECAP_STATEMENT)) return statement
  let n = 0
  const parts: string[] = []
  for (const resource of Object.keys(recap.att)) {
    const actions = Object.keys(recap.att[resource]!).map((ab) => ({ ability: ab.split('/')[0]!, action: ab.split('/')[1]! }))
    actions.sort((x, y) => x.action.localeCompare(y.action))
    const unique: Record<string, string[]> = {}
    for (const a of actions) (unique[a.ability] ??= []).push(a.action)
    parts.push(
      Object.keys(unique)
        .map((ab) => `(${++n}) '${ab}': '${unique[ab]!.join("', '")}' for '${resource}'.`)
        .join(', ')
        .replace('.,', '.'),
    )
  }
  return `${statement ? statement + ' ' : ''}${RECAP_STATEMENT}${parts.join(' ')}`
}

export function getMethodsFromRecap(encoded: string): string[] {
  const r = decodeRecap(encoded)
  return Object.keys(r.att.eip155 ?? {}).map((ab) => ab.split('/')[1]!)
}

export function getChainsFromRecap(encoded: string): string[] {
  const r = decodeRecap(encoded)
  const chains: string[] = []
  for (const res of Object.values(r.att))
    for (const limits of Object.values(res)) {
      const c = (limits[0] as { chains?: string[] } | undefined)?.chains
      if (c) chains.push(...c)
    }
  return [...new Set(chains)]
}

// ------------------------------------------------------------------ did:pkh

const NS_NAMES: Record<string, string> = { eip155: 'Ethereum', solana: 'Solana', bip122: 'Bitcoin' }
/** `did:pkh:eip155:1:0xabc` → { namespace: 'eip155', chainId: '1', address: '0xabc', chain: 'eip155:1' } */
export function parseDidPkh(iss: string) {
  const seg = iss.split(':')
  const off = iss.startsWith('did:pkh:') ? 2 : 0
  const namespace = seg[off]!
  const chainId = seg[off + 1]!
  return { namespace, chainId, address: seg[seg.length - 1]!, chain: `${namespace}:${chainId}` }
}

// ------------------------------------------------------------------ messages / cacaos

/** CAIP-122 / EIP-4361 message a wallet signs for a given CACAO payload and issuer. */
export function formatAuthMessage(p: Omit<CacaoPayload, 'iss'> & { uri?: string }, iss: string): string {
  const { namespace, chainId, address } = parseDidPkh(iss)
  if (!namespace) throw new Error(`Invalid issuer: ${iss}`)
  const aud = p.aud || p.uri
  if (!aud) throw new Error('Either `aud` or `uri` is required')
  let statement = p.statement || undefined
  const recap = getRecapFromResources(p.resources)
  if (recap) statement = formatStatementFromRecap(statement, decodeRecap(recap))
  if (statement && /\r|\n/.test(statement)) throw new Error('Statement must not contain line breaks')
  return [
    `${p.domain} wants you to sign in with your ${NS_NAMES[namespace] ?? namespace} account:`,
    address,
    '',
    statement,
    '',
    `URI: ${aud}`,
    `Version: ${p.version}`,
    `Chain ID: ${chainId}`,
    `Nonce: ${p.nonce}`,
    `Issued At: ${p.iat}`,
    p.exp ? `Expiration Time: ${p.exp}` : undefined,
    p.nbf ? `Not Before: ${p.nbf}` : undefined,
    p.requestId ? `Request ID: ${p.requestId}` : undefined,
    p.resources ? `Resources:${p.resources.map((r) => `\n- ${r}`).join('')}` : undefined,
  ]
    .filter((v) => v !== undefined)
    .join('\n')
}

/** Wallet: narrow a request's payload to the chains/methods the wallet supports (rewrites the ReCap + statement). */
export function populateAuthPayload(p: { authPayload: AuthPayload; chains: string[]; methods: string[] }): AuthPayload {
  const { authPayload } = p
  if (!p.chains.length) return authPayload
  const chains = authPayload.chains.filter((c) => p.chains.includes(c))
  if (!chains.length) throw new Error('No supported chains')
  const recapStr = getRecapFromResources(authPayload.resources)
  if (!recapStr) return { ...authPayload, chains }
  const recap = decodeRecap(recapStr)
  const requested = Object.keys(recap.att.eip155 ?? {}).map((ab) => ab.split('/')[1]!)
  let resources = authPayload.resources ?? []
  if (requested.length) {
    const supported = requested.filter((m) => p.methods.includes(m))
    if (!supported.length) throw new Error(`Supported methods don't satisfy the requested: ${JSON.stringify(requested)}`)
    recap.att.eip155 = createRecap('eip155', 'request', supported, { chains }).att.eip155!
    recap.att = sortKeys(recap.att) as Recap['att']
    resources = [...resources.slice(0, -1), encodeRecap(recap)]
  }
  const statement = formatStatementFromRecap(authPayload.statement ?? '', decodeRecap(getRecapFromResources(resources)!))
  return { ...authPayload, chains, statement, resources }
}

/** Wallet: build a signed CACAO for one chain from the (populated) payload. */
export function buildAuthObject(payload: AuthPayload, signature: CacaoSignature, iss: string): Cacao {
  if (!iss.startsWith('did:pkh:')) iss = `did:pkh:${iss}`
  return {
    h: { t: 'caip122' },
    p: {
      iss,
      domain: payload.domain,
      aud: payload.aud,
      version: payload.version,
      nonce: payload.nonce,
      iat: payload.iat,
      statement: payload.statement,
      requestId: payload.requestId,
      resources: payload.resources,
      nbf: payload.nbf,
      exp: payload.exp,
    },
    s: signature,
  }
}

/** Contract-wallet check: `isValidSignature(bytes32,bytes)` (ERC-1271). Supply `call` to perform an eth_call. */
export type Eip1271Call = (p: { chainId: string; to: string; data: Hex }) => Promise<Hex>

export async function verifyCacao(p: { cacao: Cacao; call?: Eip1271Call }): Promise<boolean> {
  const { cacao } = p
  let message: string
  try {
    message = formatAuthMessage(cacao.p, cacao.p.iss)
  } catch {
    return false
  }
  const { address, chain } = parseDidPkh(cacao.p.iss)
  try {
    if (cacao.s.t === 'eip191') return isAddressEqual(recoverMessageAddress({ message, signature: cacao.s.s as Hex }), address)
    if (cacao.s.t === 'eip1271' && p.call) {
      const sig = cacao.s.s.replace(/^0x/, '')
      const data = ('0x1626ba7e' +
        hashMessage(message).slice(2) +
        '40'.padStart(64, '0') +
        (sig.length / 2).toString(16).padStart(64, '0') +
        sig.padEnd(Math.ceil(sig.length / 64) * 64, '0')) as Hex
      const res = await p.call({ chainId: chain, to: address, data })
      return res.slice(0, 10).toLowerCase() === '0x1626ba7e'
    }
  } catch {
    return false
  }
  return false
}

/** Ensure a CACAO answers the request that was sent (domain, nonce, aud, chain, time bounds). */
export function isCacaoBoundToRequest(cacao: Cacao, request: AuthPayload): { valid: boolean; reason?: string } {
  const p = cacao.p
  if (p.domain !== request.domain) return { valid: false, reason: 'domain mismatch' }
  if (p.nonce !== request.nonce) return { valid: false, reason: 'nonce mismatch' }
  if (request.aud && p.aud !== request.aud) return { valid: false, reason: 'aud mismatch' }
  if (request.chains?.length && !request.chains.includes(parseDidPkh(p.iss).chain)) return { valid: false, reason: 'chain not requested' }
  const t = Date.now()
  if (p.exp) {
    const e = new Date(p.exp).getTime()
    if (Number.isNaN(e) || e < t) return { valid: false, reason: 'expired' }
  }
  if (p.nbf) {
    const n = new Date(p.nbf).getTime()
    if (Number.isNaN(n) || n > t) return { valid: false, reason: 'not yet valid' }
  }
  return { valid: true }
}

/** Session namespaces implied by a set of verified CACAOs. */
export function buildNamespacesFromAuth(cacaos: Cacao[]): { namespaces: SessionNamespaces; methods: string[] } {
  const methods = new Set<string>()
  const accounts = new Set<string>()
  for (const c of cacaos) {
    const { address, chain } = parseDidPkh(c.p.iss)
    const chains = [chain]
    const recap = getRecapFromResources(c.p.resources)
    if (recap) {
      getMethodsFromRecap(recap).forEach((m) => methods.add(m))
      chains.push(...getChainsFromRecap(recap))
    }
    for (const ch of chains) accounts.add(`${ch}:${address}`)
  }
  const namespaces: SessionNamespaces = {}
  for (const acc of accounts) {
    const [ns, ref] = acc.split(':')
    const n = (namespaces[ns!] ??= { chains: [], accounts: [], methods: [...methods], events: ['chainChanged', 'accountsChanged'] })
    if (!n.chains!.includes(`${ns}:${ref}`)) n.chains!.push(`${ns}:${ref}`)
    n.accounts.push(acc)
  }
  return { namespaces, methods: [...methods] }
}
