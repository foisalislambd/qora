# @qora/core

Framework‑agnostic wallet connection store and actions.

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
