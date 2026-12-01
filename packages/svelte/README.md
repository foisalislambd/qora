# @qora/svelte

```svelte
<script>
  import { createQoraStores } from '@qora/svelte'
  const { account, balance, connect, connectors } = createQoraStores(config)
</script>
{#if $account.isConnected}{$account.address} · {$balance?.formatted}{:else}
  <button on:click={() => connect(connectors[0])}>Connect</button>{/if}
```

Implements the Svelte store contract directly, so it has no runtime dependency on `svelte`.
