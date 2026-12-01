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

1. Add a changeset with each user-facing change: `pnpm changeset`.
2. On every push to `main`, the **Release** workflow (`.github/workflows/release.yml`, changesets/action) opens or updates a *Version Packages* PR.
3. Merging that PR publishes the new versions:
   - to **npm** via [Trusted Publishing](https://docs.npmjs.com/trusted-publishers) (OIDC, `id-token: write`) with provenance. There is no `NPM_TOKEN` secret;
   - then to **GitHub Packages** as `@foisalislambd/*` (`.github/workflows/publish-github-packages.yml`, which can also be run by hand or on a GitHub release).

Publishing to npm is switched on by the repository variable `NPM_TRUSTED_PUBLISHING=true`. Each package needs a trusted publisher on npmjs.com (provider GitHub Actions, owner `foisalislambd`, repository `qora`, workflow `release.yml`):

```bash
for p in core utils walletconnect connectors smart-account ui react vue svelte solana registry relay; do
  npm trust github @qora/$p --repo foisalislambd/qora --file release.yml --allow-publish -y
done
```

`node scripts/publish.mjs` does the actual publishing (pack with pnpm so `workspace:*` becomes real versions, publish the tarball with npm, skip versions already on the registry). `--dry-run` shows what would be published.

## Commit style

Conventional commits (`feat(walletconnect): …`, `fix(relay): …`, `docs: …`).
