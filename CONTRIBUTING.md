# Contributing to qora

Thanks for helping! qora is a pnpm monorepo. You need Node ≥ 22 and pnpm 10 (`corepack enable`).

```bash
pnpm install
pnpm build          # tsup → packages/*/dist (ESM + .d.ts)
pnpm typecheck
pnpm lint           # ESLint (typescript-eslint)
pnpm format         # Prettier (pnpm format:check in CI)
pnpm lint:pkg       # publint --strict on every package (exports/types/files)
pnpm test           # unit + integration (dApp↔wallet over our relay, 2-node Redis cluster)
pnpm size           # size-limit budgets (.size-limit.json)
pnpm check          # all of the above
```

## Tests

- **Unit and integration** (`pnpm test`):
  - Everything runs offline.
  - `packages/relay/test/cluster.test.ts` needs `redis-server` on `PATH` (it spawns one on a random port) or `REDIS_URL`. Without either it is skipped.
- **Live** (`pnpm test:live`, files named `live-*.test.ts`):
  - real Reown relay pairing, signing and one-click auth (needs `REOWN_PROJECT_ID` in the environment);
  - ENS on mainnet through public RPC;
  - a LI.FI quote.

  Never commit or log a project id.
- **Known-answer vectors**:
  - Crypto, ABI, EIP-712, ENSIP-15, ERC-4337 and EIP-7702 code is checked against published vectors or reference implementations.
  - Smart-account and 7702 vectors were generated with viem 2.x, which is a reference only and not a dependency. To regenerate, `npm i viem` in a scratch directory and call `getUserOperationHash` / `hashAuthorization` / `signTransaction` with the inputs in `packages/smart-account/test/smart-account.test.ts`.

## Rules

- **Runtime dependencies** are only `@noble/hashes`, `@noble/curves` and `@noble/ciphers`. Adapters may have peer dependencies. Discuss before adding anything.
- **Never hand-roll cryptography.** Use `@noble/*` or WebCrypto.
- Every package is ESM, `sideEffects: false` and tree-shakable. Keep size budgets green. If you raise one, explain why in the PR.
- Throw `QoraError` subclasses rather than bare `Error`s from public APIs.
- Add a changeset for user-facing changes: `pnpm changeset`.

## Releases

`pnpm changeset` → `pnpm version-packages`, which bumps versions and writes package CHANGELOGs. The `Release` workflow (manual) only opens a version PR. **Nothing is published to npm automatically.** Publishing is a deliberate manual step for maintainers.

## Commit style

Conventional commits (`feat(walletconnect): …`, `fix(relay): …`, `docs: …`).
