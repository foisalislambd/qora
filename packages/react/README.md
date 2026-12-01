<div align="center">

<a href="https://github.com/foisalislambd/qora"><img src="https://raw.githubusercontent.com/foisalislambd/qora/main/assets/logo.svg" alt="qora" width="64"></a>

# @qora/react

React hooks for qora: account, connect, balance, signing, contracts, transactions, ENS, SIWE, EIP-5792 and more.

[![npm](https://img.shields.io/npm/v/@qora/react?color=5b5bf7)](https://www.npmjs.com/package/@qora/react)
[![downloads](https://img.shields.io/npm/dm/@qora/react?color=00b3ff)](https://www.npmjs.com/package/@qora/react)
[![license](https://img.shields.io/github/license/foisalislambd/qora)](https://github.com/foisalislambd/qora/blob/main/LICENSE)

Part of [qora](https://github.com/foisalislambd/qora), the lightweight wallet connection toolkit.

</div>

## Install

```bash
npm install @qora/core @qora/react
```

<details>
<summary>pnpm, yarn or bun</summary>

```bash
pnpm add @qora/core @qora/react
yarn add @qora/core @qora/react
bun add @qora/core @qora/react
```

</details>

`react` (18 or later) is a peer dependency.

## Usage

```tsx
import { QoraProvider, useAccount, useConnect, useBalance, useSignMessage, useWriteContract, useWaitForTransactionReceipt } from '@qora/react'

<QoraProvider config={config}><App /></QoraProvider>
```

Hooks: `useConfig`, `useAccount`, `useChainId`, `useConnectors`, `useConnect`, `useDisconnect`, `useSwitchChain`, `useBalance`, `useBlockNumber`, `useEnsName`, `useEnsAvatar`, `useReadContract`, `useSignMessage`, `useSignTypedData`, `useSendTransaction`, `useWriteContract`, `useWaitForTransactionReceipt`, `useSendCalls`, `useCapabilities`, `useSignIn`, `useModal`, plus generic `useQuery` / `useMutation`.

## Links

- [qora on GitHub](https://github.com/foisalislambd/qora) · [documentation](https://github.com/foisalislambd/qora#readme) · [architecture](https://github.com/foisalislambd/qora/blob/main/docs/ARCHITECTURE.md)
- [npm](https://www.npmjs.com/package/@qora/react) · [source](https://github.com/foisalislambd/qora/tree/main/packages/react)
- [Changelog](https://github.com/foisalislambd/qora/blob/main/CHANGELOG.md) · [Issues](https://github.com/foisalislambd/qora/issues) · [Security](https://github.com/foisalislambd/qora/blob/main/SECURITY.md)

## License

[MIT](https://github.com/foisalislambd/qora/blob/main/LICENSE)
