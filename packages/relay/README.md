# @qora/relay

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
