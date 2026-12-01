/**
 * WalletConnect Verify API.
 *  - dApp side: `register()` obtains a v3 JWT attestation for an outgoing message from the
 *    Verify server via a hidden iframe (browser only) and it travels with `irn_publish`.
 *  - wallet side: `resolve()` validates the ES256 attestation against the Verify server's
 *    P-256 public key (or falls back to the v1 hash lookup) and yields a VerifyContext.
 */
import { p256 } from '@noble/curves/nist.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { concat, fromBase64, fromUtf8, utf8 } from './encoding.js'

export const VERIFY_SERVER = 'https://verify.walletconnect.org'
export const VERIFY_SERVER_V3 = `${VERIFY_SERVER}/v3`
export const TRUSTED_VERIFY_URLS = ['https://verify.walletconnect.com', VERIFY_SERVER]

export type Validation = 'VALID' | 'INVALID' | 'UNKNOWN'
export interface VerifyContext {
  verified: { origin: string; validation: Validation; verifyUrl: string; isScam?: boolean }
}

export interface P256Jwk {
  kty?: string
  crv?: string
  x: string
  y: string
}
export interface AttestationPayload {
  exp: number
  id: string
  origin: string
  isScam: boolean
  isVerified: boolean
}

export function decodeJwtPayload<T = unknown>(jwt: string): T {
  const part = jwt.split('.')[1]
  if (!part) throw new Error('Malformed JWT')
  return JSON.parse(fromUtf8(fromBase64(part))) as T
}

/** Verify an ES256 JWT (`r||s` signature) with a P-256 JWK; returns the payload. */
export function verifyP256Jwt<T>(token: string, key: P256Jwk): T {
  const [h, p, s] = token.split('.')
  if (!h || !p || !s) throw new Error('Malformed JWT')
  const sig = fromBase64(s)
  if (sig.length !== 64) throw new Error('Invalid signature length')
  const pub = concat(new Uint8Array([4]), fromBase64(key.x), fromBase64(key.y))
  const ok = p256.verify(sig, sha256(utf8(`${h}.${p}`)), pub, { prehash: false, format: 'compact' })
  if (!ok) throw new Error('Invalid signature')
  return decodeJwtPayload<T>(token)
}

export interface VerifyOptions {
  projectId?: string
  /** Disable all network calls (tests / server environments). */
  disabled?: boolean
  fetch?: typeof fetch
  /** Override the attestation public key (tests). */
  publicKey?: P256Jwk
  timeoutMs?: number
}

export class VerifyClient {
  private key?: { publicKey: P256Jwk; expiresAt: number }
  constructor(private opts: VerifyOptions = {}) {
    if (opts.publicKey) this.key = { publicKey: opts.publicKey, expiresAt: Number.MAX_SAFE_INTEGER }
  }

  private get f() {
    return this.opts.fetch ?? globalThis.fetch
  }

  private async withTimeout<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), this.opts.timeoutMs ?? 5000)
    try {
      return await fn(ctrl.signal)
    } finally {
      clearTimeout(t)
    }
  }

  /** dApp (browser): get a JWT attestation binding `id` (= sha256 of the encrypted message) to this origin. */
  async register(p: { id: string; decryptedId: string }): Promise<string | undefined> {
    if (this.opts.disabled || typeof window === 'undefined' || typeof document === 'undefined' || !this.opts.projectId) return undefined
    const src = `${VERIFY_SERVER_V3}/attestation?projectId=${this.opts.projectId}&origin=${encodeURIComponent(location.origin)}&id=${p.id}&decryptedId=${p.decryptedId}`
    return new Promise<string | undefined>((resolve) => {
      const iframe = document.createElement('iframe')
      const done = (v?: string) => {
        clearTimeout(timer)
        window.removeEventListener('message', onMsg)
        iframe.remove()
        resolve(v)
      }
      const timer = setTimeout(() => done(undefined), this.opts.timeoutMs ?? 5000)
      const onMsg = (ev: MessageEvent) => {
        if (typeof ev.data !== 'string') return
        try {
          const data = JSON.parse(ev.data)
          if (data.type !== 'verify_attestation') return
          if (!data.attestation) return done(undefined)
          if (decodeJwtPayload<AttestationPayload>(data.attestation).id !== p.id) return
          done(data.attestation)
        } catch {}
      }
      iframe.src = src
      iframe.style.display = 'none'
      iframe.onerror = () => done(undefined)
      window.addEventListener('message', onMsg)
      document.body.appendChild(iframe)
    })
  }

  private async publicKey(force = false): Promise<P256Jwk | undefined> {
    if (!force && this.key && this.key.expiresAt * (this.key.expiresAt < 1e12 ? 1000 : 1) > Date.now()) return this.key.publicKey
    try {
      const res = await this.withTimeout((signal) => this.f(`${VERIFY_SERVER_V3}/public-key`, { signal }))
      const j = (await res.json()) as { publicKey: P256Jwk; expiresAt: number }
      this.key = j
      return j.publicKey
    } catch {
      return undefined
    }
  }

  /** Wallet: resolve the origin attested for an incoming message. */
  async resolve(p: {
    attestation?: string
    encryptedId?: string
    hash?: string
    verifyUrl?: string
  }): Promise<{ origin: string; isScam?: boolean } | undefined> {
    if (this.opts.disabled) return undefined
    if (p.attestation) {
      let payload: AttestationPayload
      try {
        payload = decodeJwtPayload<AttestationPayload>(p.attestation)
      } catch {
        return undefined
      }
      if (p.encryptedId && payload.id !== p.encryptedId) return undefined
      for (const force of [false, true]) {
        const key = await this.publicKey(force)
        if (!key) return undefined
        try {
          const v = verifyP256Jwt<AttestationPayload>(p.attestation, key)
          if (v.exp * 1000 < Date.now()) return undefined
          return v.isVerified ? { origin: v.origin, isScam: v.isScam } : undefined
        } catch {}
      }
      return undefined
    }
    if (!p.hash) return undefined
    const url = p.verifyUrl && TRUSTED_VERIFY_URLS.includes(p.verifyUrl) ? p.verifyUrl : VERIFY_SERVER
    try {
      const res = await this.withTimeout((signal) => this.f(`${url}/attestation/${p.hash}?v2Supported=true`, { signal }))
      return res.status === 200 ? ((await res.json()) as { origin: string; isScam?: boolean }) : undefined
    } catch {
      return undefined
    }
  }

  /** Build a VerifyContext for a peer's metadata. */
  async context(p: {
    attestation?: string
    encryptedId?: string
    hash?: string
    metadataUrl?: string
    verifyUrl?: string
    linkMode?: boolean
  }): Promise<VerifyContext> {
    const ctx: VerifyContext = { verified: { origin: '', validation: 'UNKNOWN', verifyUrl: p.verifyUrl || VERIFY_SERVER } }
    if (p.linkMode) return ctx
    const r = await this.resolve(p).catch(() => undefined)
    if (r) {
      let metaOrigin = ''
      try {
        metaOrigin = new URL(p.metadataUrl ?? '').origin
      } catch {}
      ctx.verified.origin = r.origin
      ctx.verified.isScam = r.isScam
      ctx.verified.validation = r.origin === metaOrigin ? 'VALID' : 'INVALID'
    }
    return ctx
  }
}
