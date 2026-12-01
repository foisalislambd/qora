# @qora/solana

Solana wallets via the [Wallet Standard](https://github.com/wallet-standard/wallet-standard) (Phantom, Solflare, Backpack, …) — no dependencies.

```ts
import { createSolanaConfig } from '@qora/solana'
const sol = createSolanaConfig({ chain: 'solana:mainnet' })
sol.subscribe((s) => console.log(s.wallets.map((w) => w.name), s.account?.address))
await sol.connect('Phantom')
const { signatureBase58 } = await sol.signMessage('hello')
const sig = await sol.signAndSendTransaction(serializedTx)
const lamports = await sol.getBalance()
```
