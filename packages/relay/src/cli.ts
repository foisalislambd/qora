#!/usr/bin/env node
import { createRelayServer } from './server.js'

const env = process.env
const relay = createRelayServer({
  port: Number(env.PORT ?? 8787),
  host: env.HOST ?? '0.0.0.0',
  projectIds: env.PROJECT_IDS ? env.PROJECT_IDS.split(',').map((s) => s.trim()) : undefined,
  requireAuth: env.REQUIRE_AUTH !== 'false',
  log: env.LOG === 'false' ? undefined : (...a) => console.log(new Date().toISOString(), ...a),
})
const { port } = await relay.listen()
console.log(`qora relay listening on ws://0.0.0.0:${port}`)
const stop = () => void relay.close().then(() => process.exit(0))
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
