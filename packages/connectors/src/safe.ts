import { createConnector, ProviderNotFoundError, type CreateConnectorFn, type EIP1193Provider } from '@qora/core'
import { type Address, getAddress, hexToString, isHex, numberToHex } from '@qora/utils'

interface SafeInfo {
  safeAddress: Address
  chainId: number
  threshold: number
  owners: Address[]
  isReadOnly?: boolean
}

/** Safe Apps SDK postMessage communicator (the protocol the Safe{Wallet} iframe host speaks). */
export class SafeAppsCommunicator {
  private pending = new Map<string, { resolve: (v: any) => void; reject: (e: Error) => void }>()
  private allowed: RegExp[]
  constructor(allowedDomains: RegExp[] = [/^https:\/\/app\.safe\.global$/, /^https:\/\/.*\.safe\.global$/]) {
    this.allowed = allowedDomains
    window.addEventListener('message', this.onMessage)
  }
  private onMessage = (ev: MessageEvent) => {
    const d = ev.data
    if (!d || typeof d !== 'object' || !('id' in d) || !('success' in d)) return
    if (ev.source !== window.parent || !this.allowed.some((r) => r.test(ev.origin))) return
    const p = this.pending.get(d.id)
    if (!p) return
    this.pending.delete(d.id)
    if (d.success) p.resolve(d.data)
    else p.reject(new Error(d.error ?? 'Safe request failed'))
  }
  send<T>(method: string, params: unknown, timeout = 0): Promise<T> {
    const id = Math.random().toString(16).slice(2) + Date.now().toString(16)
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      window.parent.postMessage({ id, method, params, env: { sdkVersion: '9.1.0' } }, '*')
      if (timeout) setTimeout(() => this.pending.has(id) && (this.pending.delete(id), reject(new Error(`Safe ${method} timed out`))), timeout)
    })
  }
  destroy() {
    window.removeEventListener('message', this.onMessage)
  }
}

/** EIP-1193 provider over the Safe Apps protocol. Note: eth_sendTransaction returns a safeTxHash. */
export function createSafeProvider(comm: SafeAppsCommunicator, info: SafeInfo): EIP1193Provider {
  return {
    async request({ method, params }) {
      const p = (params ?? []) as any[]
      switch (method) {
        case 'eth_accounts':
        case 'eth_requestAccounts':
          return [info.safeAddress]
        case 'eth_chainId':
        case 'net_version':
          return method === 'eth_chainId' ? numberToHex(info.chainId) : String(info.chainId)
        case 'personal_sign': {
          const msg = isHex(p[0])
            ? (() => {
                try {
                  return hexToString(p[0])
                } catch {
                  return p[0]
                }
              })()
            : p[0]
          const r = await comm.send<{ signature?: string; safeTxHash?: string }>('signMessage', { message: msg })
          return r.signature ?? '0x'
        }
        case 'eth_signTypedData_v4': {
          const r = await comm.send<{ signature?: string }>('signTypedMessage', { typedData: typeof p[1] === 'string' ? JSON.parse(p[1]) : p[1] })
          return r.signature ?? '0x'
        }
        case 'eth_sendTransaction': {
          const tx = p[0]
          const r = await comm.send<{ safeTxHash: string }>('sendTransactions', {
            txs: [{ to: tx.to, value: tx.value ? BigInt(tx.value).toString() : '0', data: tx.data ?? '0x' }],
            params: tx.gas ? { safeTxGas: Number(BigInt(tx.gas)) } : undefined,
          })
          return r.safeTxHash
        }
        case 'wallet_sendCalls': {
          const r = await comm.send<{ safeTxHash: string }>('sendTransactions', {
            txs: p[0].calls.map((c: any) => ({ to: c.to, value: c.value ? BigInt(c.value).toString() : '0', data: c.data ?? '0x' })),
          })
          return { id: r.safeTxHash }
        }
        case 'wallet_getCapabilities':
          return { [numberToHex(info.chainId)]: { atomic: { status: 'supported' } } }
        default:
          return comm.send('rpcCall', { call: method, params: p })
      }
    },
    on() {},
    removeListener() {},
  }
}

export interface SafeOptions {
  allowedDomains?: RegExp[]
  /** Fail fast when not inside a Safe iframe (ms). */
  timeout?: number
}

/** Connector for dApps running as a Safe App (inside the Safe{Wallet} iframe). */
export function safe(opts: SafeOptions = {}): CreateConnectorFn {
  return createConnector(({ chains }) => {
    let provider: EIP1193Provider | undefined
    let info: SafeInfo | undefined
    const inIframe = () => typeof window !== 'undefined' && window.parent !== window
    async function getProvider() {
      if (provider) return provider
      if (!inIframe()) return undefined
      const comm = new SafeAppsCommunicator(opts.allowedDomains)
      try {
        info = await comm.send<SafeInfo>('getSafeInfo', undefined, opts.timeout ?? 1000)
      } catch {
        comm.destroy()
        return undefined
      }
      provider = createSafeProvider(comm, info)
      return provider
    }
    return {
      id: 'safe',
      name: 'Safe',
      type: 'safe',
      get installed() {
        return inIframe()
      },
      get ready() {
        return inIframe()
      },
      async connect() {
        const p = await getProvider()
        if (!p || !info) throw new ProviderNotFoundError('Safe')
        return { accounts: [getAddress(info.safeAddress)], chainId: info.chainId }
      },
      async disconnect() {},
      async getAccounts() {
        await getProvider()
        return info ? [getAddress(info.safeAddress)] : []
      },
      async getChainId() {
        await getProvider()
        if (!info) throw new ProviderNotFoundError('Safe')
        return info.chainId
      },
      getProvider,
      async isAuthorized() {
        return !!(await getProvider())
      },
      async switchChain({ chainId }) {
        if (info?.chainId === chainId) return chains.find((c) => c.id === chainId)!
        throw new Error('A Safe is bound to one chain; open the Safe on the target chain instead')
      },
    }
  })
}
