<div align="center">

<a href="https://github.com/foisalislambd/qora"><img src="https://raw.githubusercontent.com/foisalislambd/qora/main/assets/logo.svg" alt="qora" width="64"></a>

# @qora/solana

Solana wallets through the Wallet Standard (Phantom, Solflare, Backpack…), with no dependencies.

[![npm](https://img.shields.io/npm/v/@qora/solana?color=5b5bf7)](https://www.npmjs.com/package/@qora/solana)
[![downloads](https://img.shields.io/npm/dm/@qora/solana?color=00b3ff)](https://www.npmjs.com/package/@qora/solana)
[![license](https://img.shields.io/github/license/foisalislambd/qora)](https://github.com/foisalislambd/qora/blob/main/LICENSE)

Part of [qora](https://github.com/foisalislambd/qora), the lightweight wallet connection toolkit.

</div>

## Install

```bash
# npm
pnpm add @qora/solana

# GitHub Packages (same build as @foisalislambd/solana; needs @foisalislambd:registry=https://npm.pkg.github.com in .npmrc)
pnpm add @foisalislambd/solana
```

## Usage

```ts
import { createSolanaConfig } from '@qora/solana'
const sol = createSolanaConfig({ chain: 'solana:mainnet' })
sol.subscribe((s) => console.log(s.wallets.map((w) => w.name), s.account?.address))
await sol.connect('Phantom')
const { signatureBase58 } = await sol.signMessage('hello')
const sig = await sol.signAndSendTransaction(serializedTx)
const lamports = await sol.getBalance()
```

## Links

- [qora on GitHub](https://github.com/foisalislambd/qora) · [documentation](https://github.com/foisalislambd/qora#readme) · [architecture](https://github.com/foisalislambd/qora/blob/main/docs/ARCHITECTURE.md)
- [npm](https://www.npmjs.com/package/@qora/solana) · [GitHub Packages](https://github.com/foisalislambd/qora/pkgs/npm/solana) · [source](https://github.com/foisalislambd/qora/tree/main/packages/solana)
- [Changelog](https://github.com/foisalislambd/qora/blob/main/CHANGELOG.md) · [Issues](https://github.com/foisalislambd/qora/issues) · [Security](https://github.com/foisalislambd/qora/blob/main/SECURITY.md)

## License

[MIT](https://github.com/foisalislambd/qora/blob/main/LICENSE)
