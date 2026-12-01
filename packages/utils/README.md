# @qora/utils

Small, dependency‑light Ethereum utilities (keccak/secp256k1 from `@noble/*`).

```ts
import { parseEther, formatUnits, getAddress, keccak256, parseAbi, encodeFunctionData, decodeFunctionResult,
  hashTypedData, hashMessage, recoverMessageAddress, createSiweMessage, namehash, http } from '@qora/utils'

const abi = parseAbi(['function transfer(address to, uint256 amount) returns (bool)'])
const data = encodeFunctionData({ abi, functionName: 'transfer', args: ['0x…', parseEther('1')] })
const rpc = http('https://ethereum-rpc.publicnode.com', { batch: true })
await rpc.request({ method: 'eth_blockNumber' })
```

Includes: hex/bytes, keccak256, EIP‑55, units, ABI encode/decode (tuples, arrays, packed), human‑readable ABI parser, event topics/log decoding, revert decoding, EIP‑712 hashing, EIP‑191, signature recovery/verification, SIWE (EIP‑4361) create/parse/validate, ENS namehash/labelhash/DNS encoding, JSON‑RPC `http`/`fallback`/`custom` transports with batching, retries and timeouts.
