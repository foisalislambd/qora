/**
 * Coinbase Smart Wallet (keys.coinbase.com) popup protocol, implemented from scratch with
 * WebCrypto: ECDH P-256 key agreement + AES-256-GCM, postMessage framing compatible with the
 * Coinbase Wallet SDK v4 "SCW" signer. Exposes an EIP-1193 provider.
 */
type Json = any

export const CB_KEYS_URL = 'https://keys.coinbase.com/connect'
/** Protocol version announced to the popup (matches the SDK release whose framing we implement). */
const PROTOCOL_VERSION = '4.4.0'

export interface SmartWalletMetadata {
  appName: string
  appLogoUrl?: string | null
  appChainIds: number[]
}
export interface SmartWalletPreference {
  /** `all` (default): user chooses; `smartWalletOnly`: passkey smart wallet; `eoaOnly`: extension/mobile app. */
  options?: 'all' | 'smartWalletOnly' | 'eoaOnly'
  attribution?: { auto: boolean } | { dataSuffix: `0x${string}` }
  [k: string]: unknown
}

export interface RPCRequestMessage {
  id: string
  sender: string // hex SPKI public key
  content: { handshake: { method: string; params: Json } } | { encrypted: EncryptedData }
  timestamp: Date
}
export interface RPCResponseMessage {
  id?: string
  requestId: string
  sender: string
  content: { encrypted: EncryptedData } | { failure: { code?: number; message: string } }
  timestamp?: Date
}
export interface EncryptedData {
  iv: Uint8Array
  cipherText: ArrayBuffer
}

/** Transport to the wallet UI. The default opens a popup to keys.coinbase.com. */
export interface SmartWalletCommunicator {
  /** Open/focus the UI synchronously from the user gesture where possible. */
  ready(): Promise<void>
  request(message: RPCRequestMessage): Promise<RPCResponseMessage>
  close(): void
}

const subtle = () => globalThis.crypto.subtle
const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
const fromHex = (h: string) => new Uint8Array((h.match(/.{2}/g) ?? []).map((x) => parseInt(x, 16)))
const uuid = () => globalThis.crypto.randomUUID()

export async function exportKeyHex(type: 'public' | 'private', key: CryptoKey): Promise<string> {
  return toHex(new Uint8Array(await subtle().exportKey(type === 'public' ? 'spki' : 'pkcs8', key)))
}
export async function importKeyHex(type: 'public' | 'private', hex: string): Promise<CryptoKey> {
  return subtle().importKey(
    type === 'public' ? 'spki' : 'pkcs8',
    fromHex(hex),
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    type === 'private' ? ['deriveKey'] : [],
  )
}
export const generateEcdhKeyPair = () => subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey']) as Promise<CryptoKeyPair>
export const deriveAesKey = (own: CryptoKey, peer: CryptoKey) =>
  subtle().deriveKey({ name: 'ECDH', public: peer }, own, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])

export async function encryptContent(content: Json, key: CryptoKey): Promise<EncryptedData> {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12))
  const json = JSON.stringify(content, (_, v) => (v instanceof Error ? { ...((v as any).code ? { code: (v as any).code } : {}), message: v.message } : v))
  return { iv, cipherText: await subtle().encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(json)) }
}
export async function decryptContent<T = Json>(data: EncryptedData, key: CryptoKey): Promise<T> {
  return JSON.parse(new TextDecoder().decode(await subtle().decrypt({ name: 'AES-GCM', iv: data.iv as Uint8Array<ArrayBuffer> }, key, data.cipherText)))
}

class RpcError extends Error {
  code: number
  data?: unknown
  constructor(code: number, message: string, data?: unknown) {
    super(message)
    this.code = code
    this.data = data
  }
}

/** Popup communicator for keys.coinbase.com (browser only). */
export class PopupCommunicator implements SmartWalletCommunicator {
  private popup: Window | null = null
  private url: URL
  private listeners = new Map<(e: MessageEvent) => void, (e: Error) => void>()
  constructor(private opts: { url?: string; metadata: SmartWalletMetadata; preference: SmartWalletPreference }) {
    this.url = new URL(opts.url ?? CB_KEYS_URL)
  }

  private on<T>(pred: (m: any) => boolean): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const l = (e: MessageEvent) => {
        if (e.origin !== this.url.origin) return
        if (!pred(e.data)) return
        window.removeEventListener('message', l)
        this.listeners.delete(l)
        resolve(e.data as T)
      }
      window.addEventListener('message', l)
      this.listeners.set(l, reject)
    })
  }

  async ready(): Promise<void> {
    if (this.popup && !this.popup.closed) {
      this.popup.focus()
      return
    }
    const u = new URL(this.url)
    u.searchParams.set('sdkName', '@qora/connectors')
    u.searchParams.set('sdkVersion', PROTOCOL_VERSION)
    u.searchParams.set('origin', location.origin)
    u.searchParams.set('coop', 'null')
    const w = 420
    const h = 540
    const left = (window.innerWidth - w) / 2 + window.screenX
    const top = (window.innerHeight - h) / 2 + window.screenY
    const loaded = this.on<{ id: string }>((m) => m?.event === 'PopupLoaded')
    this.popup = window.open(u, `wallet_${uuid()}`, `width=${w}, height=${h}, left=${left}, top=${top}`)
    if (!this.popup) throw new RpcError(4001, 'Popup was blocked — allow popups and try again')
    this.on((m) => m?.event === 'PopupUnload').then(
      () => this.close(),
      () => {},
    )
    const msg = await loaded
    this.post({
      requestId: msg.id,
      data: { version: PROTOCOL_VERSION, metadata: this.opts.metadata, preference: this.opts.preference, location: location.toString() },
    })
  }

  private post(m: unknown) {
    this.popup?.postMessage(m, this.url.origin)
  }

  async request(message: RPCRequestMessage): Promise<RPCResponseMessage> {
    await this.ready()
    const res = this.on<RPCResponseMessage>((m) => m?.requestId === message.id)
    this.post(message)
    return res
  }

  close() {
    if (this.popup && !this.popup.closed) this.popup.close()
    this.popup = null
    for (const [l, reject] of this.listeners) {
      window.removeEventListener('message', l)
      reject(new RpcError(4001, 'User rejected the request (popup closed)'))
    }
    this.listeners.clear()
  }
}

interface KV {
  getItem(k: string): string | null
  setItem(k: string, v: string): void
  removeItem(k: string): void
}
const memoryStore = (): KV => {
  const m = new Map<string, string>()
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }
}

export interface SmartWalletProviderOptions {
  metadata: SmartWalletMetadata
  preference?: SmartWalletPreference
  keysUrl?: string
  communicator?: SmartWalletCommunicator
  storage?: KV
  /** Fallback RPC URLs for read methods before the wallet reports its own. */
  rpcMap?: Record<number, string>
}

const POPUP_METHODS = new Set([
  'eth_ecRecover',
  'personal_sign',
  'wallet_sign',
  'personal_ecRecover',
  'eth_signTransaction',
  'eth_sendTransaction',
  'eth_signTypedData_v1',
  'eth_signTypedData_v3',
  'eth_signTypedData_v4',
  'eth_signTypedData',
  'wallet_addEthereumChain',
  'wallet_watchAsset',
  'wallet_sendCalls',
  'wallet_showCallsStatus',
  'wallet_grantPermissions',
  'wallet_connect',
])

/** EIP-1193 provider for Coinbase Smart Wallet. */
export class CoinbaseSmartWalletProvider {
  readonly isCoinbaseWallet = true
  readonly isCoinbaseSmartWallet = true
  private comm: SmartWalletCommunicator
  private kv: KV
  private own?: CryptoKeyPair
  private secret?: CryptoKey
  accounts: string[]
  chain: { id: number; rpcUrl?: string }
  private listeners = new Map<string, Set<(...a: any[]) => void>>()

  constructor(private opts: SmartWalletProviderOptions) {
    this.kv = opts.storage ?? (typeof localStorage !== 'undefined' ? localStorage : memoryStore())
    this.comm = opts.communicator ?? new PopupCommunicator({ url: opts.keysUrl, metadata: opts.metadata, preference: opts.preference ?? { options: 'all' } })
    this.accounts = this.load('accounts') ?? []
    this.chain = this.load('activeChain') ?? { id: opts.metadata.appChainIds[0] ?? 1, rpcUrl: opts.rpcMap?.[opts.metadata.appChainIds[0] ?? 1] }
  }

  private load<T>(k: string): T | undefined {
    const v = this.kv.getItem(`-CBWSDK:SCWStateManager:${k}`)
    return v ? (JSON.parse(v) as T) : undefined
  }
  private store(k: string, v: unknown) {
    this.kv.setItem(`-CBWSDK:SCWStateManager:${k}`, JSON.stringify(v))
  }

  on(e: string, fn: (...a: any[]) => void) {
    ;(this.listeners.get(e) ?? this.listeners.set(e, new Set()).get(e)!).add(fn)
    return this
  }
  removeListener(e: string, fn: (...a: any[]) => void) {
    this.listeners.get(e)?.delete(fn)
    return this
  }
  private emit(e: string, ...a: unknown[]) {
    this.listeners.get(e)?.forEach((fn) => fn(...a))
  }

  private async keys(): Promise<CryptoKeyPair> {
    if (this.own) return this.own
    const priv = this.kv.getItem('-CBWSDK:SCWKeyManager:ownPrivateKey')
    const pub = this.kv.getItem('-CBWSDK:SCWKeyManager:ownPublicKey')
    if (priv && pub) this.own = { privateKey: await importKeyHex('private', priv), publicKey: await importKeyHex('public', pub) }
    else {
      this.own = await generateEcdhKeyPair()
      this.kv.setItem('-CBWSDK:SCWKeyManager:ownPrivateKey', await exportKeyHex('private', this.own.privateKey))
      this.kv.setItem('-CBWSDK:SCWKeyManager:ownPublicKey', await exportKeyHex('public', this.own.publicKey))
    }
    return this.own
  }

  private async sharedSecret(): Promise<CryptoKey | undefined> {
    if (this.secret) return this.secret
    const peer = this.kv.getItem('-CBWSDK:SCWKeyManager:peerPublicKey')
    if (!peer) return undefined
    this.secret = await deriveAesKey((await this.keys()).privateKey, await importKeyHex('public', peer))
    return this.secret
  }

  private async message(content: RPCRequestMessage['content']): Promise<RPCRequestMessage> {
    return { id: uuid(), sender: await exportKeyHex('public', (await this.keys()).publicKey), content, timestamp: new Date() }
  }

  private async decrypt(
    res: RPCResponseMessage,
  ): Promise<{ result: { value: Json } | { error: { code: number; message: string; data?: unknown } }; data?: Json }> {
    if ('failure' in res.content) throw new RpcError(res.content.failure.code ?? 4001, res.content.failure.message)
    const key = await this.sharedSecret()
    if (!key) throw new RpcError(4100, 'Invalid session')
    const out = await decryptContent<any>(res.content.encrypted, key)
    const chains = out.data?.chains as Record<string, string> | undefined
    if (chains) {
      const list = Object.entries(chains).map(([id, rpcUrl]) => ({ id: Number(id), rpcUrl }))
      this.store('availableChains', list)
      this.updateChain(this.chain.id, list)
    }
    if (out.data?.capabilities) this.store('walletCapabilities', out.data.capabilities)
    return out
  }

  private updateChain(id: number, list = this.load<{ id: number; rpcUrl: string }[]>('availableChains')): boolean {
    const c = list?.find((x) => x.id === id)
    if (!c) return false
    if (c.id !== this.chain.id || c.rpcUrl !== this.chain.rpcUrl) {
      const changed = c.id !== this.chain.id
      this.chain = c
      this.store('activeChain', c)
      if (changed) this.emit('chainChanged', `0x${c.id.toString(16)}`)
    }
    return true
  }

  private async handshake(method: string, params?: Json) {
    await this.comm.ready()
    const msg = await this.message({ handshake: { method, params: { ...this.opts.metadata, ...(params ?? {}) } } })
    const res = await this.comm.request(msg)
    if ('failure' in res.content) throw new RpcError(res.content.failure.code ?? 4001, res.content.failure.message)
    this.kv.setItem('-CBWSDK:SCWKeyManager:peerPublicKey', res.sender)
    this.secret = undefined
    const out = await this.decrypt(res)
    if ('error' in out.result) throw new RpcError(out.result.error.code, out.result.error.message, out.result.error.data)
    return out.result.value
  }

  private async popup(request: { method: string; params?: Json }) {
    await this.comm.ready()
    const key = await this.sharedSecret()
    if (!key) throw new RpcError(4100, 'No session — call eth_requestAccounts first')
    const encrypted = await encryptContent({ action: request, chainId: this.chain.id }, key)
    const out = await this.decrypt(await this.comm.request(await this.message({ encrypted })))
    if ('error' in out.result) throw new RpcError(out.result.error.code, out.result.error.message, out.result.error.data)
    return out.result.value
  }

  async request({ method, params }: { method: string; params?: Json }): Promise<any> {
    if (method === 'eth_requestAccounts' && !this.accounts.length) {
      const accounts = (await this.handshake('eth_requestAccounts')) as string[]
      this.accounts = accounts
      this.store('accounts', accounts)
      this.emit('accountsChanged', accounts)
      this.emit('connect', { chainId: `0x${this.chain.id.toString(16)}` })
      return accounts
    }
    if (!this.accounts.length) {
      if (method === 'eth_accounts') return []
      if (method === 'eth_chainId') return `0x${this.chain.id.toString(16)}`
      if (method === 'wallet_sendCalls' || method === 'wallet_connect') return this.handshake(method, params)
      throw new RpcError(4100, 'Unauthorized — connect first')
    }
    switch (method) {
      case 'eth_requestAccounts':
      case 'eth_accounts':
        return this.accounts
      case 'eth_coinbase':
        return this.accounts[0]
      case 'net_version':
        return String(this.chain.id)
      case 'eth_chainId':
        return `0x${this.chain.id.toString(16)}`
      case 'wallet_getCapabilities': {
        const caps = this.load<Record<string, unknown>>('walletCapabilities') ?? {}
        const filter = (params as [string, string[]?] | undefined)?.[1]
        return filter?.length ? Object.fromEntries(Object.entries(caps).filter(([k]) => filter.map((f) => Number(f)).includes(Number(k)))) : caps
      }
      case 'wallet_switchEthereumChain': {
        const id = Number((params as [{ chainId: string }])?.[0]?.chainId)
        if (!id) throw new RpcError(-32602, 'Invalid chainId')
        if (this.updateChain(id)) return null
        const r = await this.popup({ method, params })
        if (r === null) this.updateChain(id)
        return r
      }
      case 'wallet_revokePermissions':
        await this.disconnect()
        return null
      default: {
        if (POPUP_METHODS.has(method)) return this.popup({ method, params })
        const url = this.chain.rpcUrl ?? this.opts.rpcMap?.[this.chain.id]
        if (!url) throw new RpcError(-32603, `No RPC URL for chain ${this.chain.id}`)
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ id: Date.now(), jsonrpc: '2.0', method, params: params ?? [] }),
        })
        const j = (await res.json()) as { result?: unknown; error?: { code: number; message: string } }
        if (j.error) throw new RpcError(j.error.code, j.error.message)
        return j.result
      }
    }
  }

  async disconnect() {
    for (const k of ['accounts', 'activeChain', 'availableChains', 'walletCapabilities']) this.kv.removeItem(`-CBWSDK:SCWStateManager:${k}`)
    for (const k of ['ownPrivateKey', 'ownPublicKey', 'peerPublicKey']) this.kv.removeItem(`-CBWSDK:SCWKeyManager:${k}`)
    this.own = undefined
    this.secret = undefined
    this.accounts = []
    this.comm.close()
    this.emit('disconnect', new RpcError(4900, 'Disconnected'))
  }
}
