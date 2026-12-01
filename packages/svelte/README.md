<div align="center">

<a href="https://github.com/foisalislambd/qora"><img src="https://raw.githubusercontent.com/foisalislambd/qora/main/assets/logo.svg" alt="qora" width="64"></a>

# @qora/svelte

Svelte stores for qora, with no runtime dependency on svelte.

[![npm](https://img.shields.io/npm/v/@qora/svelte?color=5b5bf7)](https://www.npmjs.com/package/@qora/svelte)
[![downloads](https://img.shields.io/npm/dm/@qora/svelte?color=00b3ff)](https://www.npmjs.com/package/@qora/svelte)
[![license](https://img.shields.io/github/license/foisalislambd/qora)](https://github.com/foisalislambd/qora/blob/main/LICENSE)

Part of [qora](https://github.com/foisalislambd/qora), the lightweight wallet connection toolkit.

</div>

## Install

```bash
# npm
pnpm add @qora/svelte

# GitHub Packages (same build as @foisalislambd/svelte; needs @foisalislambd:registry=https://npm.pkg.github.com in .npmrc)
pnpm add @foisalislambd/svelte
```

## Usage

```svelte
<script>
  import { createQoraStores } from '@qora/svelte'
  const { account, balance, connect, connectors } = createQoraStores(config)
</script>
{#if $account.isConnected}{$account.address} · {$balance?.formatted}{:else}
  <button on:click={() => connect(connectors[0])}>Connect</button>{/if}
```

Implements the Svelte store contract directly, so it has no runtime dependency on `svelte`.

## Links

- [qora on GitHub](https://github.com/foisalislambd/qora) · [documentation](https://github.com/foisalislambd/qora#readme) · [architecture](https://github.com/foisalislambd/qora/blob/main/docs/ARCHITECTURE.md)
- [npm](https://www.npmjs.com/package/@qora/svelte) · [GitHub Packages](https://github.com/foisalislambd/qora/pkgs/npm/svelte) · [source](https://github.com/foisalislambd/qora/tree/main/packages/svelte)
- [Changelog](https://github.com/foisalislambd/qora/blob/main/CHANGELOG.md) · [Issues](https://github.com/foisalislambd/qora/issues) · [Security](https://github.com/foisalislambd/qora/blob/main/SECURITY.md)

## License

[MIT](https://github.com/foisalislambd/qora/blob/main/LICENSE)
