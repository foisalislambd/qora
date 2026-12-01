# @qora/vue

```ts
import { QoraPlugin, useAccount, useConnect, useBalance } from '@qora/vue'
app.use(QoraPlugin, { config })
const account = useAccount()       // Ref<GetAccountReturnType>
const { data: balance } = useBalance()
```
