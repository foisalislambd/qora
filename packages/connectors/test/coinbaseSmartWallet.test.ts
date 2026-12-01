import { describe, expect, it } from 'vitest'
import {
  CoinbaseSmartWalletProvider,
  coinbaseWallet,
  decryptContent,
  deriveAesKey,
  encryptContent,
  exportKeyHex,
  generateEcdhKeyPair,
  importKeyHex,
  type RPCRequestMessage,
  type RPCResponseMessage,
  type SmartWalletCommunicator,
} from '@qora/connectors'
import { createConfig, connect, getAccount, signMessage, switchChain, mainnet, base, disconnect } from '@qora/core'

const ADDR = '0x1111111111111111111111111111111111111111'

/** Simulates the keys.coinbase.com side of the SCW protocol (ECDH P-256 + AES-GCM). */
async function fakeKeysPopup(opts: { reject?: boolean } = {}) {
  const wallet = await generateEcdhKeyPair()
  const walletPub = await exportKeyHex('public', wallet.publicKey)
  const seen: string[] = []
  let secret: CryptoKey | undefined
  const comm: SmartWalletCommunicator = {
    ready: async () => {},
    close: () => {},
    async request(m: RPCRequestMessage): Promise<RPCResponseMessage> {
      secret ??= await deriveAesKey(wallet.privateKey, await importKeyHex('public', m.sender))
      const data = {
        chains: { 1: 'https://rpc.example/1', 8453: 'https://rpc.example/8453' },
        capabilities: { '0x2105': { atomicBatch: { supported: true } } },
      }
      if ('handshake' in m.content) {
        seen.push(`handshake:${m.content.handshake.method}:${m.content.handshake.params.appName}`)
        if (opts.reject) return { requestId: m.id, sender: walletPub, content: { failure: { code: 4001, message: 'User rejected' } } }
        return { requestId: m.id, sender: walletPub, content: { encrypted: await encryptContent({ result: { value: [ADDR] }, data }, secret) } }
      }
      const { action, chainId } = await decryptContent<{ action: { method: string; params: unknown[] }; chainId: number }>(m.content.encrypted, secret)
      seen.push(`${action.method}@${chainId}`)
      const value = action.method === 'personal_sign' ? `0xsig:${action.params[0]}` : null
      return { requestId: m.id, sender: walletPub, content: { encrypted: await encryptContent({ result: { value } }, secret) } }
    },
  }
  return { comm, seen }
}

const kv = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m }
}

describe('Coinbase Smart Wallet (SCW popup protocol)', () => {
  it('handshake, encrypted requests, local chain switching, capabilities, persistence', async () => {
    const { comm, seen } = await fakeKeysPopup()
    const storage = kv()
    const p = new CoinbaseSmartWalletProvider({ metadata: { appName: 'qora test', appChainIds: [1, 8453] }, communicator: comm, storage })
    expect(await p.request({ method: 'eth_accounts' })).toEqual([])
    expect(await p.request({ method: 'eth_requestAccounts' })).toEqual([ADDR])
    expect(await p.request({ method: 'personal_sign', params: ['0x68', ADDR] })).toBe('0xsig:0x68')
    const changed: string[] = []
    p.on('chainChanged', (c: string) => changed.push(c))
    expect(await p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x2105' }] })).toBeNull()
    expect(changed).toEqual(['0x2105'])
    expect(await p.request({ method: 'wallet_getCapabilities', params: [ADDR] })).toEqual({ '0x2105': { atomicBatch: { supported: true } } })
    await p.request({ method: 'personal_sign', params: ['0x01', ADDR] })
    expect(seen).toEqual(['handshake:eth_requestAccounts:qora test', 'personal_sign@1', 'personal_sign@8453'])
    // A reload restores keys + session from storage: no new handshake needed.
    const p2 = new CoinbaseSmartWalletProvider({ metadata: { appName: 'qora test', appChainIds: [1] }, communicator: comm, storage })
    expect(await p2.request({ method: 'eth_accounts' })).toEqual([ADDR])
    expect(await p2.request({ method: 'eth_chainId' })).toBe('0x2105')
    expect(await p2.request({ method: 'personal_sign', params: ['0x02', ADDR] })).toBe('0xsig:0x02')
    await p2.disconnect()
    expect([...storage.m.keys()]).toEqual([])
  })

  it('maps popup failures to EIP-1193 errors', async () => {
    const { comm } = await fakeKeysPopup({ reject: true })
    const p = new CoinbaseSmartWalletProvider({ metadata: { appName: 'x', appChainIds: [1] }, communicator: comm, storage: kv() })
    await expect(p.request({ method: 'eth_requestAccounts' })).rejects.toMatchObject({ code: 4001 })
    await expect(p.request({ method: 'personal_sign', params: [] })).rejects.toMatchObject({ code: 4100 })
  })

  it('works as a qora connector through core actions', async () => {
    const { comm } = await fakeKeysPopup()
    const config = createConfig({
      chains: [mainnet, base],
      connectors: [coinbaseWallet({ appName: 'qora', preference: 'smartWalletOnly', communicator: comm })],
      storage: null,
      multiInjectedProviderDiscovery: false,
    })
    const c = config.connectors[0]!
    expect(c.type).toBe('coinbaseWallet')
    expect(c.installed).toBe(false)
    await connect(config, { connector: c })
    expect(getAccount(config)).toMatchObject({ address: ADDR, chainId: 1 })
    expect(await signMessage(config, { message: 'hi' })).toBe('0xsig:0x6869')
    await switchChain(config, { chainId: base.id })
    expect(getAccount(config).chainId).toBe(8453)
    await disconnect(config)
  })
})
