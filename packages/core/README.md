<div align="center">

<a href="https://github.com/foisalislambd/qora"><img src="https://raw.githubusercontent.com/foisalislambd/qora/main/assets/logo.svg" alt="qora" width="64"></a>

# @qora/core

Framework-agnostic wallet connection store and actions: config, events, storage and auto-reconnect, chains, injected/EIP-6963 wallets, reads, contracts, signing, transactions, SIWE, EIP-5792 and ENS with CCIP-Read.

[![npm](https://img.shields.io/npm/v/@qora/core?color=5b5bf7)](https://www.npmjs.com/package/@qora/core)
[![downloads](https://img.shields.io/npm/dm/@qora/core?color=00b3ff)](https://www.npmjs.com/package/@qora/core)
[![license](https://img.shields.io/github/license/foisalislambd/qora)](https://github.com/foisalislambd/qora/blob/main/LICENSE)

Part of [qora](https://github.com/foisalislambd/qora), the lightweight wallet connection toolkit.

</div>

## Install

```bash
# npm
pnpm add @qora/core

# GitHub Packages (same build as @foisalislambd/core; needs @foisalislambd:registry=https://npm.pkg.github.com in .npmrc)
pnpm add @foisalislambd/core
```

## Usage

```ts
import { createConfig, mainnet, base, injected, connect, getAccount, watchAccount, getBalance, switchChain } from '@qora/core'

const config = createConfig({ chains: [mainnet, base], connectors: [injected()] })
// Every EIP-6963 wallet is added to config.connectors automatically.
await connect(config, { connector: config.connectors[0] })
watchAccount(config, { onChange: (a) => console.log(a.address, a.chainId) })
const { formatted, symbol } = await getBalance(config, { address: getAccount(config).address! })
await switchChain(config, { chainId: base.id })
```

- **State**: `config.getState()`, `config.subscribe(selector, listener)`.
- **Storage**: `createStorage({ storage: localStorage | cookieStorage() | memoryStorage() })`, or `storage: null`.
- **SSR**: `createConfig({ ssr: true })` then call `reconnect(config)` after hydration.
- **Transports**: `transports: { 1: http('https://…', { batch: true }), 8453: fallback([http(a), http(b)]) }`.
- **Custom chains**: `defineChain({ id, name, nativeCurrency, rpcUrls })`.
- **Connector plugin API**: implement `ConnectorImpl` and wrap with `createConnector(fn)`; add at runtime with `config.addConnector(fn)`.
- **Actions**: `connect`, `disconnect`, `reconnect`, `getAccount`, `switchChain`, `addChain`, `getBalance`, `getBlockNumber`, `watchBlockNumber`, `call`, `readContract`, `multicall`, `estimateGas`, `getTransactionReceipt`, `waitForTransactionReceipt`, `signMessage`, `signTypedData`, `sendTransaction`, `writeContract`, `simulateContract`, `watchAsset`, `getEnsName`, `getEnsAddress`, `getEnsText`, `getEnsAvatar`, `signInWithEthereum`, `getCapabilities`, `sendCalls`, `getCallsStatus`, `waitForCallsStatus`, `showCallsStatus`.
- **Testing**: `mock({ accounts, handlers })` connector.

## ENS

- `getEnsAddress`, `getEnsName`, `getEnsText`, `getEnsAvatar` and `getEnsResolver` go through the **ENS Universal Resolver**, with a fallback to the registry.
- **EIP-3668 CCIP-Read** is built in, including the local batch gateway. Off-chain and L2 names such as `*.base.eth`, `*.cb.id` and `*.uni.eth` resolve with no extra setup.
- `getEnsAddress(config, { name, coinType })` resolves ENSIP-11 multichain addresses (`toCoinType(chainId)`).
- Names are normalised with full **ENSIP-15** (`@qora/utils/ensip15`). Pass `strict: true` to throw on invalid input.
- Contract calls follow `OffchainLookup` reverts automatically. Turn this off with `createConfig({ ccipRead: false })` or per call with `call(config, { …, ccipRead: false })`.

## Pluggable extensions: these need a provider

qora runs no custody, liquidity or fiat infrastructure. The interfaces below let you plug one in:

| Interface | Helpers | Included adapters |
| --- | --- | --- |
| `EmbeddedWalletProvider`: email / SMS / social / passkey login | `embeddedWallet(provider)` connector, `NotAuthenticatedError` | none. Wrap Privy, Dynamic, Magic, Web3Auth, Turnkey… |
| `SwapProvider`: swaps and bridges | `getSwapQuote`, `executeSwap` (exact or max approval, expiry check) | `lifi()` (keyless public API, rate-limited) |
| `OnrampProvider`: fiat to crypto | `openOnramp` (popup, https only) | `coinbaseOnramp({ getSessionToken })`. Needs your server and a CDP key. |

```ts
const config = createConfig({ chains, connectors: [injected(), embeddedWallet(myPrivyAdapter)] })
const quote = await getSwapQuote(config, lifi(), { sellToken: NATIVE_TOKEN, buyToken: USDC, sellAmount: parseEther('0.01') })
const { hash } = await executeSwap(config, { quote })
```

React: `useSwapQuote`, `useExecuteSwap`, `useOnramp`, `useEmbeddedLogin`.

## Errors

Everything thrown extends `QoraError` (`shortMessage`, `details`, `code`, `cause`, `walk()`):

- `UserRejectedRequestError` (4001)
- `ConnectorNotConnectedError`
- `ProviderNotFoundError`
- `ChainNotConfiguredError`
- `SwitchChainError`
- `RpcError`
- `WalletConnectError`
- `OffchainLookupError`
- `SwapError`
- `TimeoutError`

`normalizeError(e)` maps raw provider errors onto these. `ProviderErrorCode` lists the EIP-1193 and EIP-1474 codes.

## Links

- [qora on GitHub](https://github.com/foisalislambd/qora) · [documentation](https://github.com/foisalislambd/qora#readme) · [architecture](https://github.com/foisalislambd/qora/blob/main/docs/ARCHITECTURE.md)
- [npm](https://www.npmjs.com/package/@qora/core) · [GitHub Packages](https://github.com/foisalislambd/qora/pkgs/npm/core) · [source](https://github.com/foisalislambd/qora/tree/main/packages/core)
- [Changelog](https://github.com/foisalislambd/qora/blob/main/CHANGELOG.md) · [Issues](https://github.com/foisalislambd/qora/issues) · [Security](https://github.com/foisalislambd/qora/blob/main/SECURITY.md)

## License

[MIT](https://github.com/foisalislambd/qora/blob/main/LICENSE)
