import {
  type Config,
  type Connector,
  type GetAccountReturnType,
  connect,
  disconnect,
  getAccount,
  getBalance,
  signMessage,
  switchChain,
  watchAccount,
  watchChainId,
  signTypedData,
  sendTransaction,
  writeContract,
  readContract,
  getEnsName,
  reconnect,
  type ReadContractParameters,
  type SendTransactionParameters,
  type WriteContractParameters,
} from '@qora/core'
import type { Address, TypedData } from '@qora/utils'
import { type App, type InjectionKey, type Ref, inject, onScopeDispose, readonly, ref, shallowRef, watch, unref, type MaybeRef, getCurrentScope } from 'vue'

export const QoraConfigKey: InjectionKey<Config> = Symbol('qora')

/** `app.use(QoraPlugin, { config })` */
export const QoraPlugin = {
  install(app: App, opts: { config: Config; reconnectOnMount?: boolean }) {
    app.provide(QoraConfigKey, opts.config)
    if (opts.reconnectOnMount !== false && opts.config._internal.ssr && typeof window !== 'undefined') void reconnect(opts.config)
  },
}

export function useConfig(config?: Config): Config {
  const c = config ?? inject(QoraConfigKey, undefined)
  if (!c) throw new Error('useConfig: install QoraPlugin or pass a config')
  return c
}

const dispose = (fn: () => void) => getCurrentScope() && onScopeDispose(fn)

export function useAccount(config?: Config): Readonly<Ref<GetAccountReturnType>> {
  const c = useConfig(config)
  const r = shallowRef(getAccount(c))
  dispose(watchAccount(c, { onChange: (a) => (r.value = a) }))
  return readonly(r) as Readonly<Ref<GetAccountReturnType>>
}

export function useChainId(config?: Config) {
  const c = useConfig(config)
  const r = ref(c.getState().chainId)
  dispose(watchChainId(c, { onChange: (id) => (r.value = id) }))
  return readonly(r)
}

function useAsync<A extends unknown[], R>(fn: (...a: A) => Promise<R>) {
  const data = shallowRef<R>()
  const error = shallowRef<Error | null>(null)
  const isPending = ref(false)
  const run = async (...a: A) => {
    isPending.value = true
    error.value = null
    try {
      return (data.value = await fn(...a))
    } catch (e) {
      error.value = e as Error
      throw e
    } finally {
      isPending.value = false
    }
  }
  return { data, error, isPending, run }
}

export function useConnect(config?: Config) {
  const c = useConfig(config)
  const m = useAsync((p: { connector: Connector; chainId?: number }) => connect(c, p))
  return { ...m, connect: m.run, connectors: c.connectors }
}
export function useDisconnect(config?: Config) {
  const c = useConfig(config)
  const m = useAsync(() => disconnect(c))
  return { ...m, disconnect: m.run }
}
export function useSwitchChain(config?: Config) {
  const c = useConfig(config)
  const m = useAsync((p: { chainId: number }) => switchChain(c, p))
  return { ...m, switchChain: m.run, chains: c.chains }
}
export function useSignMessage(config?: Config) {
  const c = useConfig(config)
  const m = useAsync((p: { message: string }) => signMessage(c, p))
  return { ...m, signMessage: m.run }
}
export function useSignTypedData(config?: Config) {
  const c = useConfig(config)
  const m = useAsync((p: TypedData) => signTypedData(c, p))
  return { ...m, signTypedData: m.run }
}
export function useSendTransaction(config?: Config) {
  const c = useConfig(config)
  const m = useAsync((p: SendTransactionParameters) => sendTransaction(c, p))
  return { ...m, sendTransaction: m.run }
}
export function useWriteContract(config?: Config) {
  const c = useConfig(config)
  const m = useAsync((p: WriteContractParameters) => writeContract(c, p))
  return { ...m, writeContract: m.run }
}

/** Reactive query: re-runs when any reactive dependency in `deps` changes. */
function useWatched<T>(deps: () => unknown, fn: () => Promise<T> | undefined) {
  const data = shallowRef<T>()
  const error = shallowRef<Error | null>(null)
  const isLoading = ref(false)
  const refetch = async () => {
    const p = fn()
    if (!p) return
    isLoading.value = true
    try {
      data.value = await p
      error.value = null
    } catch (e) {
      error.value = e as Error
    } finally {
      isLoading.value = false
    }
  }
  watch(deps, () => void refetch(), { immediate: true })
  return { data, error, isLoading, refetch }
}

export function useBalance(p: { address?: MaybeRef<Address | undefined>; chainId?: MaybeRef<number | undefined> } = {}, config?: Config) {
  const c = useConfig(config)
  const account = useAccount(c)
  return useWatched(
    () => [unref(p.address) ?? account.value.address, unref(p.chainId) ?? account.value.chainId],
    () => {
      const address = unref(p.address) ?? account.value.address
      return address ? getBalance(c, { address, chainId: unref(p.chainId) ?? account.value.chainId }) : undefined
    },
  )
}

export function useEnsName(p: { address: MaybeRef<Address | undefined> }, config?: Config) {
  const c = useConfig(config)
  return useWatched(
    () => unref(p.address),
    () => {
      const a = unref(p.address)
      return a ? getEnsName(c, { address: a }) : undefined
    },
  )
}

export function useReadContract(p: MaybeRef<ReadContractParameters>, config?: Config) {
  const c = useConfig(config)
  return useWatched(
    () => JSON.stringify(unref(p), (_, v) => (typeof v === 'bigint' ? v.toString() : v)),
    () => readContract(c, unref(p)),
  )
}
