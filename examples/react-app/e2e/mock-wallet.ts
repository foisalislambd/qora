/**
 * Mock injected wallet used by the screenshot / e2e harness (scripts/screenshots.mjs).
 * Announces itself over EIP-6963 like a real extension.
 *
 * - Reads (account, chain) impersonate a public address so the dApp shows real mainnet balance + ENS.
 *   Impersonation is read-only: signatures are made with a throwaway demo key, and the page reports
 *   the recovered signer, so nothing claims to be signed by the impersonated account.
 * - `window.__mockWallet.hold = true` keeps eth_requestAccounts pending (to capture the "connecting" state)
 *   until `__mockWallet.approve()` / `__mockWallet.reject()`.
 */
import { privateKeyToAccount, hashTypedData, type Hex } from '@qora/utils'

const DEMO_KEY = '0x4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318' as const // public test key — never fund it
const signer = privateKeyToAccount(DEMO_KEY)
const params = new URLSearchParams(location.search)
const account = (params.get('as') ?? '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045') as Hex // vitalik.eth (read-only)
let chainId = '0x1'
const listeners: Record<string, ((v: unknown) => void)[]> = {}
const emit = (e: string, v: unknown) => (listeners[e] ?? []).forEach((f) => f(v))
let pending: { resolve: (v: unknown) => void; reject: (e: unknown) => void } | undefined

const state = {
  hold: false,
  signer: signer.address,
  approve: () => pending?.resolve([account]),
  reject: () => pending?.reject(Object.assign(new Error('User rejected the request.'), { code: 4001 })),
}
;(window as any).__mockWallet = state

const provider = {
  isQoraDemo: true,
  on(e: string, f: (v: unknown) => void) {
    ;(listeners[e] ??= []).push(f)
  },
  removeListener(e: string, f: (v: unknown) => void) {
    listeners[e] = (listeners[e] ?? []).filter((x) => x !== f)
  },
  async request({ method, params: p = [] }: { method: string; params?: any[] }): Promise<unknown> {
    switch (method) {
      case 'eth_requestAccounts':
        if (!state.hold) return [account]
        return new Promise((resolve, reject) => (pending = { resolve, reject }))
      case 'eth_accounts':
        return [account]
      case 'eth_chainId':
        return chainId
      case 'wallet_switchEthereumChain':
        chainId = p[0].chainId
        emit('chainChanged', chainId)
        return null
      case 'wallet_addEthereumChain':
        return null
      case 'personal_sign':
        return signer.signMessage({ message: { raw: p[0] } })
      case 'eth_signTypedData_v4':
        return signer.signHash(hashTypedData(JSON.parse(p[1])))
      case 'wallet_getCapabilities':
        throw Object.assign(new Error('Method not supported'), { code: 4200 })
      default:
        throw Object.assign(new Error(`Demo wallet does not support ${method}`), { code: 4200 })
    }
  },
}

const icon = `data:image/svg+xml;base64,${btoa(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#7c5cff"/><stop offset="1" stop-color="#00c2ff"/></linearGradient></defs><rect width="64" height="64" rx="16" fill="url(#g)"/><path d="M20 22h24v20H20z" fill="none" stroke="#fff" stroke-width="4" stroke-linejoin="round"/><circle cx="38" cy="32" r="3" fill="#fff"/></svg>',
)}`
const announce = () =>
  window.dispatchEvent(
    new CustomEvent('eip6963:announceProvider', {
      detail: Object.freeze({ info: { uuid: '6f1c3d1e-8f1a-4c1e-9b0a-1f2e3d4c5b6a', name: 'Demo Wallet', icon, rdns: 'dev.qora.demo' }, provider }),
    }),
  )
window.addEventListener('eip6963:requestProvider', announce)
announce()
