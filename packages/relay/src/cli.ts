#!/usr/bin/env node
import { createRelayServer } from './server.js'
import { RedisStorage } from './redis.js'

const env = process.env
const relay = createRelayServer({
  port: Number(env.PORT ?? 8787),
  host: env.HOST ?? '0.0.0.0',
  projectIds: env.PROJECT_IDS
    ? env.PROJECT_IDS.split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined,
  requireAuth: env.REQUIRE_AUTH !== 'false',
  storage: env.REDIS_URL ? new RedisStorage({ url: env.REDIS_URL, prefix: env.REDIS_PREFIX }) : undefined,
  nodeId: env.NODE_ID,
  metricsToken: env.METRICS_TOKEN,
  maxConnections: env.MAX_CONNECTIONS ? Number(env.MAX_CONNECTIONS) : undefined,
  maxMailbox: env.MAX_MAILBOX ? Number(env.MAX_MAILBOX) : undefined,
  log: env.LOG === 'false' ? undefined : (...a) => console.log(new Date().toISOString(), ...a),
})
const { port } = await relay.listen()
console.log(`qora relay node ${relay.nodeId} listening on ws://0.0.0.0:${port} (storage: ${env.REDIS_URL ? 'redis' : 'memory'})`)
let stopping = false
const stop = () => {
  if (stopping) return
  stopping = true
  void relay.close().then(() => process.exit(0))
  setTimeout(() => process.exit(1), 10_000).unref()
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
