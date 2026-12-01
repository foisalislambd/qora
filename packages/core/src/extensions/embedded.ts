/**
 * Email / social login ("embedded wallets") — a pluggable interface, NOT a built-in custody service.
 *
 * qora does not run key-management infrastructure. Plug in a provider (Privy, Dynamic, Magic, Web3Auth,
 * Turnkey, Openfort, Reown's own auth…) by implementing `EmbeddedWalletProvider` with that vendor's SDK.
 * The resulting connector behaves like any other qora connector (hooks, modal, signing).
 */
import { injected } from '../injected.js'
import { QoraError } from '../errors.js'
import { type CreateConnectorFn, type EIP1193Provider, createConnector } from '../types.js'

export type AuthMethod = 'email' | 'sms' | 'google' | 'apple' | 'x' | 'discord' | 'github' | 'farcaster' | 'telegram' | 'passkey' | (string & {})

export interface EmbeddedUser {
  id?: string
  email?: string
  phone?: string
  username?: string
  method?: AuthMethod
}

export type LoginResult = { status: 'otp_sent'; to: string } | { status: 'redirecting' } | { status: 'authenticated'; user?: EmbeddedUser }

export interface EmbeddedWalletProvider {
  id: string
  name: string
  icon?: string
  methods: readonly AuthMethod[]
  /** Start a login: send an OTP (email/sms), open an OAuth popup/redirect, or run a passkey ceremony. */
  login(p: { method: AuthMethod; email?: string; phone?: string; redirectUrl?: string }): Promise<LoginResult>
  /** Complete an OTP login. */
  verifyOtp?(p: { code: string }): Promise<EmbeddedUser | void>
  /** Called on page load after an OAuth redirect. */
  handleRedirect?(): Promise<EmbeddedUser | null>
  isAuthenticated(): Promise<boolean>
  getUser?(): Promise<EmbeddedUser | null>
  /** EIP-1193 provider backed by the vendor's signer (MPC, TEE, passkey…). */
  getProvider(): Promise<EIP1193Provider>
  logout(): Promise<void>
}

export class NotAuthenticatedError extends QoraError {
  override name = 'NotAuthenticatedError'
  constructor(provider: string) {
    super(`${provider}: not authenticated — call login()/verifyOtp() before connect()`)
  }
}

/** Turn an EmbeddedWalletProvider into a qora connector (type `embedded`). */
export function embeddedWallet(p: EmbeddedWalletProvider): CreateConnectorFn {
  return createConnector((ctx) => {
    let provider: EIP1193Provider | undefined
    const inner = injected({ target: { id: p.id, name: p.name, icon: p.icon, provider: () => provider } })(ctx)
    const ensure = async () => (provider ??= await p.getProvider())
    return {
      ...inner,
      id: p.id,
      name: p.name,
      icon: p.icon,
      type: 'embedded',
      installed: false,
      ready: true,
      /** Vendor hooks exposed for custom login UIs. */
      embedded: p,
      async setup() {
        await p.handleRedirect?.().catch(() => null)
      },
      async connect(params) {
        if (!(await p.isAuthenticated())) throw new NotAuthenticatedError(p.name)
        await ensure()
        return inner.connect(params)
      },
      async disconnect() {
        await inner.disconnect().catch(() => {})
        await p.logout()
        provider = undefined
      },
      async getProvider() {
        return ensure()
      },
      async isAuthorized() {
        if (!(await p.isAuthenticated().catch(() => false))) return false
        await ensure()
        return inner.isAuthorized()
      },
    }
  })
}
