<div align="center">

<a href="https://github.com/foisalislambd/qora"><img src="https://raw.githubusercontent.com/foisalislambd/qora/main/assets/logo.svg" alt="qora" width="64"></a>

# @qora/smart-account

Account abstraction: ERC-4337 user operations (EntryPoint v0.6 to v0.9), bundler and paymaster clients, SimpleAccount, Simple7702Account and EIP-7702 transactions.

[![npm](https://img.shields.io/npm/v/@qora/smart-account?color=5b5bf7)](https://www.npmjs.com/package/@qora/smart-account)
[![downloads](https://img.shields.io/npm/dm/@qora/smart-account?color=00b3ff)](https://www.npmjs.com/package/@qora/smart-account)
[![license](https://img.shields.io/github/license/foisalislambd/qora)](https://github.com/foisalislambd/qora/blob/main/LICENSE)

Part of [qora](https://github.com/foisalislambd/qora), the lightweight wallet connection toolkit.

</div>

## Install

```bash
# npm
pnpm add @qora/smart-account

# GitHub Packages (same build as @foisalislambd/smart-account; needs @foisalislambd:registry=https://npm.pkg.github.com in .npmrc)
pnpm add @foisalislambd/smart-account
```

## Usage

- **ERC-4337 user operations** for EntryPoint **v0.6 / v0.7 / v0.8 / v0.9**:
  - `getUserOperationHash`, plus packing and unpacking;
  - EIP-712 typed data for v0.8+;
  - EIP-7702 `initCode` substitution.
- **Bundler client** (`eth_sendUserOperation`, `eth_estimateUserOperationGas`, `eth_getUserOperationReceipt`, `eth_getUserOperationByHash`, `eth_supportedEntryPoints`, `waitForUserOperationReceipt`).
  - Works with any ERC-4337 bundler: Pimlico, Alchemy, Biconomy, Candide, Etherspot, or one you host yourself.
- **ERC-7677 paymaster client** (`pm_getPaymasterStubData`, `pm_getPaymasterData`) for sponsored gas.
- **Accounts**
  - `toSimpleSmartAccount`: eth-infinitism SimpleAccount on v0.7, with a counterfactual address and deployment on first use.
  - `toSimple7702SmartAccount`: the EOA itself becomes the smart account by delegating to `Simple7702Account` (v0.8/v0.9). The authorization is signed and attached automatically on first use.
- **EIP-7702 helpers**:
  - `hashAuthorization`, `signAuthorization` (via `privateKeyToAccount`);
  - `recoverAuthorizationAddress`, `verifyAuthorization`, `prepareAuthorization`;
  - `getDelegate`, `getDelegation`, `isDelegated`;
  - type-4 `serializeTransactionEip7702`, `hashTransactionEip7702`, `signTransactionEip7702`.

```ts
import { http, privateKeyToAccount } from '@qora/utils'
import { toSimple7702SmartAccount, createBundlerClient, createPaymasterClient, sendUserOperation } from '@qora/smart-account'

const client = http('https://mainnet.base.org')
const account = await toSimple7702SmartAccount({ client, owner: privateKeyToAccount(process.env.PK as `0x${string}`) })
const bundler = createBundlerClient({ transport: process.env.BUNDLER_URL!, entryPointVersion: '0.8' })
const paymaster = createPaymasterClient({ transport: process.env.PAYMASTER_URL! }) // optional

const { hash, wait } = await sendUserOperation({
  account, bundler, paymaster,
  calls: [{ to: '0x…', value: 1n }, { to: '0x…', data: '0x…' }], // batched atomically
})
const receipt = await wait()
```

To use a browser wallet as the owner of a SimpleAccount, call `providerOwner(provider, address)`. A 7702 account needs a raw-hash or typed-data signer. Most browser wallets will not sign EIP-7702 authorizations for dApps. With those wallets, use EIP-5792 `wallet_sendCalls` (`sendCalls` in `@qora/core`) and let the wallet do the delegation itself.

> **Provider needed.** You need a bundler URL, and a paymaster URL if you want sponsorship. Both come from a vendor or a bundler you run. The hash and serialisation vectors in the tests are cross-checked against viem. Live submission to a bundler is not covered in CI, because that needs an API key and funds.

## Links

- [qora on GitHub](https://github.com/foisalislambd/qora) · [documentation](https://github.com/foisalislambd/qora#readme) · [architecture](https://github.com/foisalislambd/qora/blob/main/docs/ARCHITECTURE.md)
- [npm](https://www.npmjs.com/package/@qora/smart-account) · [GitHub Packages](https://github.com/foisalislambd/qora/pkgs/npm/smart-account) · [source](https://github.com/foisalislambd/qora/tree/main/packages/smart-account)
- [Changelog](https://github.com/foisalislambd/qora/blob/main/CHANGELOG.md) · [Issues](https://github.com/foisalislambd/qora/issues) · [Security](https://github.com/foisalislambd/qora/blob/main/SECURITY.md)

## License

[MIT](https://github.com/foisalislambd/qora/blob/main/LICENSE)
