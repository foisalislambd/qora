import { describe, expect, it, vi } from 'vitest'
import {
  createConfig,
  createEmitter,
  createStorage,
  memoryStorage,
  mock,
  mainnet,
  sepolia,
  connect,
  disconnect,
  reconnect,
  getAccount,
  switchChain,
  watchAccount,
  getBalance,
  readContract,
  custom,
  injected,
  createProviderStore,
  signMessage,
  sendCalls,
  getCapabilities,
  UserRejectedRequestError,
} from '@qora/core'
import { encodeAbiParameters, parseAbi } from '@qora/utils'

const A = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed' as const

describe('emitter', () => {
  it('on/once/off', () => {
    const e = createEmitter<{ x: number }>()
    const fn = vi.fn()
    const once = vi.fn()
    const off = e.on('x', fn)
    e.once('x', once)
    e.emit('x', 1)
    e.emit('x', 2)
    off()
    e.emit('x', 3)
    expect(fn.mock.calls).toEqual([[1], [2]])
    expect(once).toHaveBeenCalledTimes(1)
  })
})

describe('storage', () => {
  it('round-trips bigint and Map', async () => {
    const s = createStorage({ storage: memoryStorage() })
    await s.setItem('k', { a: 1n, m: new Map([['x', 2n]]) })
    expect(await s.getItem('k')).toEqual({ a: 1n, m: new Map([['x', 2n]]) })
  })
})

describe('config + mock connector', () => {
  const make = (storage = memoryStorage(), extra = {}) =>
    createConfig({ chains: [mainnet, sepolia], connectors: [mock({ accounts: [A], ...extra })], storage, multiInjectedProviderDiscovery: false })

  it('connects, switches chain, disconnects', async () => {
    const config = make()
    const changes: string[] = []
    watchAccount(config, { onChange: (a) => changes.push(a.status) })
    await connect(config, { connector: config.connectors[0]! })
    expect(getAccount(config)).toMatchObject({ address: A, chainId: 1, isConnected: true })
    await switchChain(config, { chainId: sepolia.id })
    expect(getAccount(config).chainId).toBe(sepolia.id)
    await disconnect(config)
    expect(getAccount(config).isDisconnected).toBe(true)
    expect(changes).toEqual(['connecting', 'connected', 'connected', 'disconnected'])
  })

  it('persists and reconnects', async () => {
    const storage = memoryStorage()
    const c1 = make(storage)
    await connect(c1, { connector: c1.connectors[0]! })
    await new Promise((r) => setTimeout(r, 10))
    const c2 = make(storage)
    await reconnect(c2)
    expect(getAccount(c2)).toMatchObject({ address: A, isConnected: true })
  })

  it('normalises user rejection', async () => {
    const config = make(memoryStorage(), { rejectConnect: true })
    await expect(connect(config, { connector: config.connectors[0]! })).rejects.toBeInstanceOf(UserRejectedRequestError)
    expect(getAccount(config).status).toBe('disconnected')
  })

  it('routes wallet requests to the connector', async () => {
    const calls: any[] = []
    const config = make(memoryStorage(), {
      handlers: {
        personal_sign: (p: unknown) => (calls.push(p), '0xsig'),
        wallet_sendCalls: (p: unknown) => (calls.push(p), { id: 'batch-1' }),
        wallet_getCapabilities: () => ({ '0x1': { atomic: { status: 'supported' } } }),
      },
    })
    await connect(config, { connector: config.connectors[0]! })
    expect(await signMessage(config, { message: 'hi' })).toBe('0xsig')
    expect(calls[0]).toEqual(['0x6869', A])
    expect(await sendCalls(config, { calls: [{ to: A, value: 1n }] })).toEqual({ id: 'batch-1' })
    expect(calls[1][0]).toMatchObject({ version: '2.0.0', chainId: '0x1', calls: [{ to: A, value: '0x1' }] })
    expect(await getCapabilities(config)).toEqual({ 1: { atomic: { status: 'supported' } } })
  })
})

describe('read actions via transport', () => {
  it('getBalance & readContract', async () => {
    const request = vi.fn(async ({ method }: { method: string }) => {
      if (method === 'eth_getBalance') return '0xde0b6b3a7640000'
      if (method === 'eth_call') return encodeAbiParameters([{ type: 'uint256' }], [42n])
      throw new Error(method)
    })
    const config = createConfig({ chains: [mainnet], transports: { 1: custom({ request }) }, storage: null, multiInjectedProviderDiscovery: false })
    expect(await getBalance(config, { address: A })).toEqual({ value: 10n ** 18n, decimals: 18, symbol: 'ETH', formatted: '1' })
    const abi = parseAbi(['function totalSupply() view returns (uint256)'])
    expect(await readContract(config, { address: A, abi, functionName: 'totalSupply' })).toBe(42n)
  })
})

describe('injected + EIP-6963', () => {
  it('discovers announced providers and connects', async () => {
    const target = new EventTarget()
    const provider = {
      request: async ({ method }: { method: string }) => (method === 'eth_chainId' ? '0xaa36a7' : method.endsWith('ccounts') ? [A.toLowerCase()] : null),
      on() {},
      removeListener() {},
    }
    target.addEventListener('eip6963:requestProvider', () =>
      target.dispatchEvent(
        Object.assign(new Event('eip6963:announceProvider'), { detail: { info: { uuid: '1', name: 'Test', icon: 'data:', rdns: 'io.test' }, provider } }),
      ),
    )
    ;(globalThis as any).window = Object.assign(target, { ethereum: provider })
    try {
      const store = createProviderStore()
      expect(store.getProviders().map((p) => p.info.rdns)).toEqual(['io.test'])
      const config = createConfig({ chains: [mainnet, sepolia], connectors: [injected()], storage: memoryStorage(), ssr: true })
      const ids = config.connectors.map((c) => c.id)
      expect(ids).toEqual(['injected', 'io.test'])
      await connect(config, { connector: config.connectors[1]! })
      expect(getAccount(config)).toMatchObject({ address: A, chainId: 11155111 })
    } finally {
      delete (globalThis as any).window
    }
  })
})

describe('CCIP-Read (EIP-3668)', async () => {
  const { createConfig, mainnet, call, custom } = await import('@qora/core')
  const { encodeAbiParameters, toFunctionSelector, concat, RpcError } = await import('@qora/utils')
  const SENDER = '0x1234567890123456789012345678901234567890'
  const lookup = concat([
    '0x556f1830',
    encodeAbiParameters(
      [{ type: 'address' }, { type: 'string[]' }, { type: 'bytes' }, { type: 'bytes4' }, { type: 'bytes' }],
      [SENDER, ['https://gw.test/{sender}/{data}.json'], '0xdeadbeef', toFunctionSelector('cb(bytes,bytes)'), '0x0102'],
    ),
  ])
  it('follows OffchainLookup through a gateway and calls back', async () => {
    const seen: string[] = []
    const config = createConfig({
      chains: [mainnet],
      storage: null,
      multiInjectedProviderDiscovery: false,
      transports: {
        1: custom({
          async request({ method, params }: any) {
            if (method !== 'eth_call') throw new Error(method)
            const data: string = params[0].data
            seen.push(data.slice(0, 10))
            if (data === '0xabcdef01') throw new RpcError(3, 'execution reverted', lookup)
            return '0x' + 'ff'.repeat(32)
          },
        }),
      },
      ccipRead: {
        request: async ({ sender, urls, data }) => (
          expect([sender, urls[0], data]).toEqual([SENDER, 'https://gw.test/{sender}/{data}.json', '0xdeadbeef']),
          '0xcafe'
        ),
      },
    })
    expect(await call(config, { to: SENDER, data: '0xabcdef01' })).toBe('0x' + 'ff'.repeat(32))
    expect(seen).toEqual(['0xabcdef01', toFunctionSelector('cb(bytes,bytes)')])
  })
  it('rejects lookups whose sender is not the callee', async () => {
    const config = createConfig({
      chains: [mainnet],
      storage: null,
      multiInjectedProviderDiscovery: false,
      transports: {
        1: custom({
          async request() {
            throw new RpcError(3, 'reverted', lookup)
          },
        }),
      },
    })
    await expect(call(config, { to: '0x0000000000000000000000000000000000000001', data: '0x01' })).rejects.toThrow(/does not match/)
  })
})
