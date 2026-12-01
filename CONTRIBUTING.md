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
- Note user-facing changes in `CHANGELOG.md` under *Unreleased*.

## Releases

The version of every `@qora/*` package comes from one place: the first line of [`VERSION.md`](VERSION.md).

1. Change the first line of `VERSION.md` to the new version, e.g. `0.2.0` (must be higher than the last release).
2. Optionally write release notes below it (and move *Unreleased* in `CHANGELOG.md` under the new version).
3. Commit and push to `main`.

The push runs `.github/workflows/release.yml`. It:

- checks the version: if it is not higher than the latest `v*` tag, it logs "nothing to release" and stops;
- sets the version in every `package.json`, builds and tests;
- publishes all `@qora/*` packages to **npm** with [Trusted Publishing](https://docs.npmjs.com/trusted-publishers) (OIDC) and provenance. There is no `NPM_TOKEN`;
- commits the version bump back to `main` (as github-actions, `[skip ci]`), creates the tag `vX.Y.Z` and a GitHub release with the notes from `VERSION.md` (auto-generated if empty);
- publishes the same builds to **GitHub Packages** as `@foisalislambd/*`.

Prerelease versions (e.g. `1.0.0-rc.1`) are published under the `next` dist-tag and marked as a prerelease. Versions already on a registry are skipped, so if a run fails you can fix the cause and re-run it (*Actions → Release → Run workflow*).

One-time setup (done): each package has a trusted publisher on npmjs.com bound to the workflow file `release.yml`. Do not rename that file.

```bash
for p in core utils walletconnect connectors smart-account ui react vue svelte solana registry relay; do
  npm trust github @qora/$p --repo foisalislambd/qora --file release.yml --allow-publish -y
done
```

A brand-new package must be published once by hand (`pnpm build`, then `npm publish --access public` in its folder) and get the same `npm trust` command before CI can publish it.

Locally, `node scripts/version.mjs check` shows whether the current `VERSION.md` would release, and `node scripts/publish.mjs --dry-run` shows what would be published.

## Commit style

Conventional commits (`feat(walletconnect): …`, `fix(relay): …`, `docs: …`).
