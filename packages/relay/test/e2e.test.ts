import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createRelayServer } from '@qora/relay'
import { SignClient, EthereumProvider, memoryKV, type Session } from '@qora/walletconnect'

const ACCOUNT = '0xab16a96D359eC26a11e2C2b3d8f8B8942d5Bfcdb'
const meta = (name: string) => ({ name, description: name, url: `https://${name}.test`, icons: [] })
let relay: ReturnType<typeof createRelayServer>
let relayUrl: string

beforeAll(async () => {
  relay = createRelayServer({ projectIds: ['test-project'] })
  const { port } = await relay.listen(0, '127.0.0.1')
  relayUrl = `ws://127.0.0.1:${port}`
})
afterAll(() => relay.close())

const until = <T>(fn: (resolve: (v: T) => void) => void) => new Promise<T>((r) => fn(r))

async function makeWallet(storage = memoryKV()) {
  const wallet = await SignClient.init({ projectId: 'test-project', relayUrl, metadata: meta('wallet'), storage })
  wallet.on('session_proposal', async ({ id, params }) => {
    const chains = [...(params.requiredNamespaces.eip155?.chains ?? []), ...(params.optionalNamespaces?.eip155?.chains ?? [])]
    const methods = [...new Set([...(params.requiredNamespaces.eip155?.methods ?? []), ...(params.optionalNamespaces?.eip155?.methods ?? [])])]
    await wallet.approve({
      id,
      namespaces: { eip155: { chains, accounts: chains.map((c) => `${c}:${ACCOUNT}`), methods, events: ['chainChanged', 'accountsChanged'] } },
    })
  })
  wallet.on('session_request', async ({ id, topic, params }) => {
    const response =
      params.request.method === 'personal_sign'
        ? { id, result: '0xsigned:' + (params.request.params as string[])[0] }
        : { id, error: { code: 5000, message: 'User rejected.' } }
    await wallet.respond({ topic, response }).catch(() => {}) // client may already be destroyed
  })
  return wallet
}

describe('WalletConnect v2 end-to-end over the qora relay', () => {
  it('rejects connections without a valid project id', async () => {
    const res = await new Promise<number>((resolve) => {
      const ws = new WebSocket(`${relayUrl}?projectId=nope`)
      ws.onerror = () => resolve(-1)
      ws.onopen = () => resolve(1)
    })
    expect(res).toBe(-1)
  })

  it('pairs, settles, routes requests, events, ping and delete', async () => {
    const dapp = await SignClient.init({ projectId: 'test-project', relayUrl, metadata: meta('dapp'), storage: memoryKV() })
    const wallet = await makeWallet()

    const { uri, approval } = await dapp.connect({
      requiredNamespaces: { eip155: { chains: ['eip155:1'], methods: ['personal_sign', 'eth_sendTransaction'], events: ['chainChanged', 'accountsChanged'] } },
      optionalNamespaces: { eip155: { chains: ['eip155:137'], methods: ['personal_sign'], events: [] } },
    })
    expect(uri).toMatch(/^wc:[0-9a-f]{64}@2\?/)
    await wallet.pair({ uri: uri! })
    const session: Session = await approval()
    expect(session.namespaces.eip155!.accounts).toContain(`eip155:1:${ACCOUNT}`)
    expect(session.peer.metadata.name).toBe('wallet')

    const sig = await dapp.request<string>({ topic: session.topic, chainId: 'eip155:1', request: { method: 'personal_sign', params: ['0x6869', ACCOUNT] } })
    expect(sig).toBe('0xsigned:0x6869')
    await expect(dapp.request({ topic: session.topic, chainId: 'eip155:1', request: { method: 'eth_sendTransaction', params: [{}] } })).rejects.toMatchObject({
      code: 5000,
    })
    await expect(dapp.request({ topic: session.topic, chainId: 'eip155:1', request: { method: 'eth_signTransaction' } })).rejects.toMatchObject({ code: 5101 })

    const evt = until<string>((r) => dapp.on('session_event', ({ params }) => r(params.event.name)))
    await wallet.emitEvent({ topic: session.topic, chainId: 'eip155:1', event: { name: 'chainChanged', data: 137 } })
    expect(await evt).toBe('chainChanged')

    const upd = until<number>((r) => dapp.on('session_update', ({ params }) => r(params.namespaces.eip155!.accounts.length)))
    await wallet.update({ topic: session.topic, namespaces: { eip155: { ...session.namespaces.eip155!, accounts: [`eip155:1:${ACCOUNT}`] } } })
    expect(await upd).toBe(1)

    await wallet.extend({ topic: session.topic })
    await dapp.ping({ topic: session.topic })

    const del = until<string>((r) => wallet.on('session_delete', ({ topic }) => r(topic)))
    await dapp.disconnect({ topic: session.topic })
    expect(await del).toBe(session.topic)
    expect(dapp.sessions.size).toBe(0)
    await Promise.all([dapp.destroy(), wallet.destroy()])
  })

  it('restores a persisted session after reload (store-and-forward while offline)', async () => {
    const dappStore = memoryKV()
    const walletStore = memoryKV()
    let dapp = await SignClient.init({ projectId: 'test-project', relayUrl, metadata: meta('dapp'), storage: dappStore })
    const wallet = await makeWallet(walletStore)
    const { uri, approval } = await dapp.connect({ optionalNamespaces: { eip155: { chains: ['eip155:1'], methods: ['personal_sign'], events: [] } } })
    await wallet.pair({ uri: uri! })
    const session = await approval()
    await dapp.destroy()

    // dApp reloads: same storage → same relay identity, keys and session.
    dapp = await SignClient.init({ projectId: 'test-project', relayUrl, metadata: meta('dapp'), storage: dappStore })
    expect(dapp.getActiveSessions().map((s) => s.topic)).toEqual([session.topic])
    const sig = await dapp.request<string>({ topic: session.topic, chainId: 'eip155:1', request: { method: 'personal_sign', params: ['0x01', ACCOUNT] } })
    expect(sig).toBe('0xsigned:0x01')
    await Promise.all([dapp.destroy(), wallet.destroy()])
  })

  it('EIP-1193 EthereumProvider over a session', async () => {
    const wallet = await makeWallet()
    const provider = await EthereumProvider.init({ projectId: 'test-project', relayUrl, metadata: meta('dapp'), storage: memoryKV(), optionalChains: [1, 137] })
    provider.on('display_uri', (uri: string) => void wallet.pair({ uri }))
    const accounts = await provider.request<string[]>({ method: 'eth_requestAccounts' })
    expect(accounts).toEqual([ACCOUNT])
    expect(await provider.request({ method: 'eth_chainId' })).toBe('0x1')
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x89' }] })
    expect(await provider.request({ method: 'eth_chainId' })).toBe('0x89')
    expect(await provider.request({ method: 'personal_sign', params: ['0xff', ACCOUNT] })).toBe('0xsigned:0xff')
    await provider.disconnect()
    await Promise.all([provider.client.destroy(), wallet.destroy()])
  })
})

describe('@qora/connectors walletConnect + @qora/core actions', () => {
  it('connects through the config and signs via core actions', async () => {
    const { createConfig, connect, getAccount, signMessage, switchChain, disconnect, mainnet, polygon } = await import('@qora/core')
    const { walletConnect } = await import('@qora/connectors')
    const wallet = await makeWallet()
    const config = createConfig({
      chains: [mainnet, polygon],
      connectors: [walletConnect({ projectId: 'test-project', relayUrl, storage: memoryKV(), metadata: meta('dapp') })],
      storage: null,
      multiInjectedProviderDiscovery: false,
    })
    const wc = config.connectors[0]!
    wc.emitter.on('message', ({ type, data }) => type === 'display_uri' && void wallet.pair({ uri: data as string }))
    await connect(config, { connector: wc })
    expect(getAccount(config)).toMatchObject({ address: ACCOUNT, chainId: 1, isConnected: true })
    expect(await signMessage(config, { message: 'hi' })).toBe('0xsigned:0x6869')
    await switchChain(config, { chainId: polygon.id })
    expect(getAccount(config).chainId).toBe(137)
    await disconnect(config)
    expect(getAccount(config).isDisconnected).toBe(true)
    await wallet.destroy()
  })
})
