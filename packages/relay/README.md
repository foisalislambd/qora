<div align="center">

<a href="https://github.com/foisalislambd/qora"><img src="https://raw.githubusercontent.com/foisalislambd/qora/main/assets/logo.svg" alt="qora" width="64"></a>

# @qora/relay

A self-hostable WalletConnect-compatible relay: zero dependencies, store-and-forward, Redis cluster, health checks, Prometheus metrics and Docker.

[![npm](https://img.shields.io/npm/v/@qora/relay?color=5b5bf7)](https://www.npmjs.com/package/@qora/relay)
[![downloads](https://img.shields.io/npm/dm/@qora/relay?color=00b3ff)](https://www.npmjs.com/package/@qora/relay)
[![license](https://img.shields.io/github/license/foisalislambd/qora)](https://github.com/foisalislambd/qora/blob/main/LICENSE)

Part of [qora](https://github.com/foisalislambd/qora), the lightweight wallet connection toolkit.

</div>

## Install

```bash
# npm
pnpm add @qora/relay        # or run it: npx @qora/relay

# GitHub Packages (same build as @foisalislambd/relay; needs @foisalislambd:registry=https://npm.pkg.github.com in .npmrc)
pnpm add @foisalislambd/relay
```

## Usage

A self‑hostable relay compatible with qora's WalletConnect client — for your own wallet app (third‑party mobile wallets only connect to the WalletConnect network relay).

```bash
pnpm --filter @qora/relay build && PORT=8787 PROJECT_IDS=my-app node packages/relay/dist/cli.js
# Docker (from repo root)
docker build -f packages/relay/Dockerfile -t qora-relay . && docker run -p 8787:8787 qora-relay
```

- RFC 6455 WebSocket server written from scratch (no `ws` dependency)
- did:key EdDSA JWT auth (`?auth=` or `Authorization: Bearer`), optional `PROJECT_IDS` allow‑list
- `irn_publish`, `irn_subscribe`, `irn_batchSubscribe`, `irn_unsubscribe`, `irn_fetchMessages`, server‑pushed `irn_subscription` with acks
- Store‑and‑forward mailbox with TTL, redelivery of un‑acked messages, token‑bucket rate limiting, heartbeats, `/health`

Env: `PORT`, `HOST`, `PROJECT_IDS` (comma list), `REQUIRE_AUTH` (`false` to allow anonymous), `LOG`.

```ts
import { createRelayServer } from '@qora/relay'
const relay = createRelayServer({ projectIds: ['my-app'] })
await relay.listen(8787)
```

## Horizontal scaling (multi-node + Redis)

```bash
REDIS_URL=redis://redis:6379 NODE_ID=relay-a node dist/cli.js
REDIS_URL=redis://redis:6379 NODE_ID=relay-b node dist/cli.js
# or: docker compose -f packages/relay/docker-compose.yml up   (redis + 2 relays + Caddy LB on :8080)
```

- **Pluggable storage** (`RelayStorage`):
  - `MemoryStorage` is the default, for a single node.
  - `RedisStorage({ url, prefix })` gives a shared mailbox (ZSET by expiry), dedupe (`SET NX PX`) and per-client ack keys. Messages fan out across nodes over Redis pub/sub, so a dApp on node A and a wallet on node B can talk.
  - Needs Redis ≥ 7. Speaks RESP2 over `net`/`tls`, with no client library.
- **Delivery**: ack-based. Un-acked messages are re-delivered after 30 s. Messages published while a peer is offline are stored and forwarded once it subscribes, on any node.
- **Health**: `/health` (liveness) and `/ready` (storage ping; returns 503 while draining). The Docker `HEALTHCHECK` uses `/ready`.
- **Metrics**: `/metrics` in Prometheus text format, with these series and a `node` label:
  - `qora_relay_clients`
  - `qora_relay_topics`
  - `qora_relay_connections_total` / `_rejected_total`
  - `qora_relay_messages_published_total` / `_delivered_total` / `_acked_total` / `_duplicate_total`
  - `qora_relay_rpc_total`
  - `qora_relay_rate_limited_total`
  - `qora_relay_errors_total`
  - `qora_relay_uptime_seconds`

  Set `METRICS_TOKEN` to require `Authorization: Bearer <token>`.
- **Limits**: `MAX_CONNECTIONS` (returns 503 when reached), `MAX_MAILBOX` per topic, and a per-connection subscription cap. Shutdown is graceful: clients get close code 1012 and reconnect to another node.

All env vars: `PORT`, `HOST`, `PROJECT_IDS`, `REQUIRE_AUTH`, `REDIS_URL`, `REDIS_PREFIX`, `NODE_ID`, `METRICS_TOKEN`, `MAX_CONNECTIONS`, `MAX_MAILBOX`, `LOG`.

> Third-party mobile wallets only connect to the WalletConnect network relay, so self-host only for your own wallet or app pairs.

## Links

- [qora on GitHub](https://github.com/foisalislambd/qora) · [documentation](https://github.com/foisalislambd/qora#readme) · [architecture](https://github.com/foisalislambd/qora/blob/main/docs/ARCHITECTURE.md)
- [npm](https://www.npmjs.com/package/@qora/relay) · [GitHub Packages](https://github.com/foisalislambd/qora/pkgs/npm/relay) · [source](https://github.com/foisalislambd/qora/tree/main/packages/relay)
- [Changelog](https://github.com/foisalislambd/qora/blob/main/CHANGELOG.md) · [Issues](https://github.com/foisalislambd/qora/issues) · [Security](https://github.com/foisalislambd/qora/blob/main/SECURITY.md)

## License

[MIT](https://github.com/foisalislambd/qora/blob/main/LICENSE)
