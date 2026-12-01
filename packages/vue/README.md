<div align="center">

<a href="https://github.com/foisalislambd/qora"><img src="https://raw.githubusercontent.com/foisalislambd/qora/main/assets/logo.svg" alt="qora" width="64"></a>

# @qora/vue

Vue 3 composables and plugin for qora.

[![npm](https://img.shields.io/npm/v/@qora/vue?color=5b5bf7)](https://www.npmjs.com/package/@qora/vue)
[![downloads](https://img.shields.io/npm/dm/@qora/vue?color=00b3ff)](https://www.npmjs.com/package/@qora/vue)
[![license](https://img.shields.io/github/license/foisalislambd/qora)](https://github.com/foisalislambd/qora/blob/main/LICENSE)

Part of [qora](https://github.com/foisalislambd/qora), the lightweight wallet connection toolkit.

</div>

## Install

```bash
npm install @qora/core @qora/vue
```

<details>
<summary>pnpm, yarn or bun</summary>

```bash
pnpm add @qora/core @qora/vue
yarn add @qora/core @qora/vue
bun add @qora/core @qora/vue
```

</details>

`vue` (3.3 or later) is a peer dependency.

## Usage

```ts
import { QoraPlugin, useAccount, useConnect, useBalance } from '@qora/vue'
app.use(QoraPlugin, { config })
const account = useAccount()       // Ref<GetAccountReturnType>
const { data: balance } = useBalance()
```

## Links

- [qora on GitHub](https://github.com/foisalislambd/qora) · [documentation](https://github.com/foisalislambd/qora#readme) · [architecture](https://github.com/foisalislambd/qora/blob/main/docs/ARCHITECTURE.md)
- [npm](https://www.npmjs.com/package/@qora/vue) · [source](https://github.com/foisalislambd/qora/tree/main/packages/vue)
- [Changelog](https://github.com/foisalislambd/qora/blob/main/CHANGELOG.md) · [Issues](https://github.com/foisalislambd/qora/issues) · [Security](https://github.com/foisalislambd/qora/blob/main/SECURITY.md)

## License

[MIT](https://github.com/foisalislambd/qora/blob/main/LICENSE)
