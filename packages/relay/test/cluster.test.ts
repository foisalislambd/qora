import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { createRelayServer, RedisStorage, RedisConnection } from '@qora/relay'
import { SignClient, memoryKV } from '@qora/walletconnect'

const ACCOUNT = '0xab16a96D359eC26a11e2C2b3d8f8B8942d5Bfcdb'
const meta = (name: string) => ({ name, description: name, url: `https://${name}.test`, icons: [] })
const hasRedisBin = spawnSync('redis-server', ['--version']).status === 0
let redisUrl = process.env.REDIS_URL
let proc: ChildProcess | undefined

describe.skipIf(!redisUrl && !hasRedisBin)('relay cluster (2 nodes, shared Redis)', () => {
  const nodes: ReturnType<typeof createRelayServer>[] = []
  const urls: string[] = []

  beforeAll(async () => {
    if (!redisUrl) {
      const port = 20000 + Math.floor(Math.random() * 20000)
      proc = spawn('redis-server', ['--port', String(port), '--save', '', '--appendonly', 'no'], { stdio: 'ignore' })
      redisUrl = `redis://127.0.0.1:${port}`
      for (let i = 0; i < 50; i++) {
        try {
          const c = new RedisConnection(redisUrl)
          await c.cmd('PING')
          await c.close()
          break
        } catch {
          await new Promise((r) => setTimeout(r, 100))
        }
      }
    }
    const prefix = `qora:test:${Date.now()}`
    for (const id of ['a', 'b']) {
      const n = createRelayServer({ nodeId: id, storage: new RedisStorage({ url: redisUrl!, prefix }) })
      const { port } = await n.listen(0, '127.0.0.1')
      nodes.push(n)
      urls.push(`ws://127.0.0.1:${port}`)
    }
  })
  afterAll(async () => {
    await Promise.all(nodes.map((n) => n.close()))
    proc?.kill()
  })

  it('dApp on node A and wallet on node B settle a session and exchange requests', async () => {
    const dapp = await SignClient.init({ relayUrl: urls[0], metadata: meta('dapp'), storage: memoryKV() })
    const wallet = await SignClient.init({ relayUrl: urls[1], metadata: meta('wallet'), storage: memoryKV() })
    wallet.on('session_proposal', ({ id }) =>
      wallet.approve({ id, namespaces: { eip155: { chains: ['eip155:1'], accounts: [`eip155:1:${ACCOUNT}`], methods: ['personal_sign'], events: [] } } }),
    )
    wallet.on('session_request', ({ id, topic }) => wallet.respond({ topic, response: { id, result: '0xok' } }))
    const { uri, approval } = await dapp.connect({ optionalNamespaces: { eip155: { chains: ['eip155:1'], methods: ['personal_sign'], events: [] } } })
    await wallet.pair({ uri: uri! })
    const session = await approval()
    expect(await dapp.request({ topic: session.topic, chainId: 'eip155:1', request: { method: 'personal_sign', params: ['0x00', ACCOUNT] } })).toBe('0xok')
    await Promise.all([dapp.destroy(), wallet.destroy()])
  })

  it('store-and-forward across nodes: message published on A while the peer is offline is delivered on B', async () => {
    const dapp = await SignClient.init({ relayUrl: urls[0], metadata: meta('dapp'), storage: memoryKV() })
    const { uri } = await dapp.connect({ optionalNamespaces: { eip155: { chains: ['eip155:1'], methods: ['personal_sign'], events: [] } } })
    // The proposal is now in the Redis mailbox; the wallet comes online later, on the other node.
    await new Promise((r) => setTimeout(r, 100))
    const wallet = await SignClient.init({ relayUrl: urls[1], metadata: meta('wallet'), storage: memoryKV() })
    const got = new Promise<string>((r) => wallet.on('session_proposal', ({ params }) => r(params.proposer.metadata.name)))
    await wallet.pair({ uri: uri! })
    expect(await got).toBe('dapp')
    await Promise.all([dapp.destroy(), wallet.destroy()])
  })

  it('exposes health, readiness and Prometheus metrics per node', async () => {
    const http = urls[0]!.replace('ws://', 'http://')
    const health = await (await fetch(`${http}/health`)).json()
    expect(health).toMatchObject({ status: 'ok', node: 'a' })
    const ready = await fetch(`${http}/ready`)
    expect(ready.status).toBe(200)
    const metrics = await (await fetch(`${http}/metrics`)).text()
    expect(metrics).toMatch(/qora_relay_messages_published_total\{node="a",tag="1100"\} \d+/)
    expect(metrics).toMatch(/qora_relay_clients\{node="a"\} \d+/)
  })
})
