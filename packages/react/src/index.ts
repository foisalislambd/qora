import {
  type Config,
  type Connector,
  type GetAccountReturnType,
  type GetBalanceReturnType,
  type TransactionReceipt,
  type ReadContractParameters,
  type WriteContractParameters,
  type SendTransactionParameters,
  type Call,
  connect,
  disconnect,
  getAccount,
  getBalance,
  getBlockNumber,
  getEnsAvatar,
  getEnsName,
  readContract,
  reconnect,
  sendCalls,
  sendTransaction,
  signInWithEthereum,
  signMessage,
  signTypedData,
  switchChain,
  waitForTransactionReceipt,
  watchAccount,
  watchBlockNumber,
  watchChainId,
  watchConnectors,
  writeContract,
  getCapabilities,
  type SignInParameters,
  type SwapProvider,
  type SwapQuoteRequest,
  type SwapQuote,
  type OnrampProvider,
  type OnrampParams,
  type EmbeddedWalletProvider,
  type AuthMethod,
  getSwapQuote,
  executeSwap,
  openOnramp,
} from '@qora/core'
import type { Address, Hex, TypedData } from '@qora/utils'
import { createContext, createElement, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'

const Ctx = createContext<Config | undefined>(undefined)

export function QoraProvider(props: { config: Config; children?: ReactNode; reconnectOnMount?: boolean }) {
  const { config, reconnectOnMount = true } = props
  useEffect(() => {
    if (reconnectOnMount && config._internal.ssr) void reconnect(config)
  }, [config, reconnectOnMount])
  return createElement(Ctx.Provider, { value: config }, props.children)
}

export function useConfig(config?: Config): Config {
  const c = useContext(Ctx) ?? config
  if (!c) throw new Error('useConfig must be used within <QoraProvider>')
  return c
}

export function useAccount(): GetAccountReturnType {
  const config = useConfig()
  const cache = useRef<GetAccountReturnType>(getAccount(config))
  const sub = useCallback((cb: () => void) => watchAccount(config, { onChange: (a) => ((cache.current = a), cb()) }), [config])
  return useSyncExternalStore(
    sub,
    () => cache.current,
    () => cache.current,
  )
}

export function useChainId(): number {
  const config = useConfig()
  const sub = useCallback((cb: () => void) => watchChainId(config, { onChange: cb }), [config])
  return useSyncExternalStore(
    sub,
    () => config.getState().chainId,
    () => config.getState().chainId,
  )
}

export function useConnectors(): readonly Connector[] {
  const config = useConfig()
  const [list, setList] = useState(() => [...config.connectors])
  useEffect(() => watchConnectors(config, { onChange: (c) => setList([...c]) }), [config])
  return list
}

// --------------------------------------------------------------- tiny query/mutation primitives

export type Status = 'idle' | 'pending' | 'success' | 'error'
export interface MutationResult<V, R> {
  mutate: (v: V) => void
  mutateAsync: (v: V) => Promise<R>
  data?: R
  error: Error | null
  status: Status
  isPending: boolean
  isSuccess: boolean
  isError: boolean
  reset: () => void
}

export function useMutation<V, R>(fn: (v: V) => Promise<R>): MutationResult<V, R> {
  const [s, set] = useState<{ data?: R; error: Error | null; status: Status }>({ error: null, status: 'idle' })
  const fnRef = useRef(fn)
  fnRef.current = fn
  const mutateAsync = useCallback(async (v: V) => {
    set({ error: null, status: 'pending' })
    try {
      const data = await fnRef.current(v)
      set({ data, error: null, status: 'success' })
      return data
    } catch (e) {
      set({ error: e as Error, status: 'error' })
      throw e
    }
  }, [])
  return {
    ...s,
    mutateAsync,
    mutate: useCallback((v: V) => void mutateAsync(v).catch(() => {}), [mutateAsync]),
    isPending: s.status === 'pending',
    isSuccess: s.status === 'success',
    isError: s.status === 'error',
    reset: useCallback(() => set({ error: null, status: 'idle' }), []),
  }
}

export interface QueryResult<T> {
  data?: T
  error: Error | null
  status: 'pending' | 'success' | 'error'
  isLoading: boolean
  isFetching: boolean
  refetch: () => Promise<void>
}

const queryCache = new Map<string, { data: unknown; at: number }>()

/** Minimal keyed query with stale-time cache, refetch and optional polling. */
export function useQuery<T>(
  key: unknown[],
  fn: () => Promise<T>,
  opts: { enabled?: boolean; staleTime?: number; refetchInterval?: number } = {},
): QueryResult<T> {
  const k = JSON.stringify(key, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
  const enabled = opts.enabled ?? true
  const cached = queryCache.get(k)
  const [s, set] = useState<{ data?: T; error: Error | null; fetching: boolean }>({ data: cached?.data as T, error: null, fetching: false })
  const fnRef = useRef(fn)
  fnRef.current = fn
  const run = useCallback(async () => {
    set((x) => ({ ...x, fetching: true }))
    try {
      const data = await fnRef.current()
      queryCache.set(k, { data, at: Date.now() })
      set({ data, error: null, fetching: false })
    } catch (e) {
      set((x) => ({ ...x, error: e as Error, fetching: false }))
    }
  }, [k])
  useEffect(() => {
    if (!enabled) return
    const c = queryCache.get(k)
    if (c) set({ data: c.data as T, error: null, fetching: false })
    if (!c || Date.now() - c.at > (opts.staleTime ?? 4000)) void run()
    if (!opts.refetchInterval) return
    const t = setInterval(run, opts.refetchInterval)
    return () => clearInterval(t)
  }, [k, enabled, run, opts.refetchInterval, opts.staleTime])
  const status = s.error ? 'error' : s.data !== undefined ? 'success' : 'pending'
  return { data: s.data, error: s.error, status, isLoading: status === 'pending' && enabled, isFetching: s.fetching, refetch: run }
}

// --------------------------------------------------------------- hooks

export function useConnect() {
  const config = useConfig()
  const connectors = useConnectors()
  const m = useMutation((p: { connector: Connector; chainId?: number }) => connect(config, p))
  return { ...m, connect: m.mutate, connectAsync: m.mutateAsync, connectors }
}

export function useDisconnect() {
  const config = useConfig()
  const m = useMutation((p: { connector?: Connector } | void) => disconnect(config, p ?? {}))
  return { ...m, disconnect: m.mutate, disconnectAsync: m.mutateAsync }
}

export function useSwitchChain() {
  const config = useConfig()
  const m = useMutation((p: { chainId: number }) => switchChain(config, p))
  return { ...m, switchChain: m.mutate, switchChainAsync: m.mutateAsync, chains: config.chains }
}

export function useBalance(p: { address?: Address; chainId?: number; token?: Address; refetchInterval?: number } = {}): QueryResult<GetBalanceReturnType> {
  const config = useConfig()
  const account = useAccount()
  const address = p.address ?? account.address
  const chainId = p.chainId ?? account.chainId ?? config.getState().chainId
  return useQuery(['balance', address, chainId, p.token], () => getBalance(config, { address: address!, chainId, token: p.token }), {
    enabled: !!address,
    refetchInterval: p.refetchInterval,
  })
}

export function useBlockNumber(p: { chainId?: number; watch?: boolean } = {}) {
  const config = useConfig()
  const [n, setN] = useState<bigint>()
  useEffect(() => {
    if (p.watch) return watchBlockNumber(config, { chainId: p.chainId, onBlockNumber: setN })
    void getBlockNumber(config, { chainId: p.chainId })
      .then(setN)
      .catch(() => {})
  }, [config, p.chainId, p.watch])
  return { data: n }
}

export function useEnsName(p: { address?: Address; chainId?: number } = {}) {
  const config = useConfig()
  return useQuery(['ensName', p.address, p.chainId], () => getEnsName(config, { address: p.address!, chainId: p.chainId }), {
    enabled: !!p.address,
    staleTime: 300_000,
  })
}

export function useEnsAvatar(p: { name?: string | null; chainId?: number } = {}) {
  const config = useConfig()
  return useQuery(['ensAvatar', p.name, p.chainId], () => getEnsAvatar(config, { name: p.name!, chainId: p.chainId }), {
    enabled: !!p.name,
    staleTime: 300_000,
  })
}

export function useReadContract(p: ReadContractParameters & { enabled?: boolean; refetchInterval?: number }) {
  const config = useConfig()
  const { enabled, refetchInterval, abi: _abi, ...rest } = p
  return useQuery(['read', rest.address, rest.functionName, rest.args, rest.chainId], () => readContract(config, p), { enabled, refetchInterval })
}

export function useSignMessage() {
  const config = useConfig()
  const m = useMutation((p: { message: string | { raw: Hex } }) => signMessage(config, p))
  return { ...m, signMessage: m.mutate, signMessageAsync: m.mutateAsync }
}

export function useSignTypedData() {
  const config = useConfig()
  const m = useMutation((p: TypedData) => signTypedData(config, p))
  return { ...m, signTypedData: m.mutate, signTypedDataAsync: m.mutateAsync }
}

export function useSendTransaction() {
  const config = useConfig()
  const m = useMutation((p: SendTransactionParameters) => sendTransaction(config, p))
  return { ...m, sendTransaction: m.mutate, sendTransactionAsync: m.mutateAsync }
}

export function useWriteContract() {
  const config = useConfig()
  const m = useMutation((p: WriteContractParameters) => writeContract(config, p))
  return { ...m, writeContract: m.mutate, writeContractAsync: m.mutateAsync }
}

export function useWaitForTransactionReceipt(p: { hash?: Hex; chainId?: number; confirmations?: number }): QueryResult<TransactionReceipt> {
  const config = useConfig()
  return useQuery(['receipt', p.hash, p.chainId, p.confirmations], () => waitForTransactionReceipt(config, { ...p, hash: p.hash! }), {
    enabled: !!p.hash,
    staleTime: Infinity,
  })
}

export function useSendCalls() {
  const config = useConfig()
  const m = useMutation((p: { calls: readonly Call[]; chainId?: number }) => sendCalls(config, p))
  return { ...m, sendCalls: m.mutate, sendCallsAsync: m.mutateAsync }
}

export function useCapabilities() {
  const config = useConfig()
  const { address, chainId } = useAccount()
  return useQuery(['capabilities', address, chainId], () => getCapabilities(config), { enabled: !!address })
}

export function useSignIn() {
  const config = useConfig()
  const m = useMutation((p: SignInParameters | void) => signInWithEthereum(config, p ?? {}))
  return { ...m, signIn: m.mutate, signInAsync: m.mutateAsync }
}

/** Open the qora modal from React (requires @qora/ui `createQora`). */
export function useModal() {
  return useMemo(() => {
    const get = () => (globalThis as { __qora?: { open(v?: string): void; close(): void } }).__qora
    return { open: (view?: string) => get()?.open(view), close: () => get()?.close() }
  }, [])
}

/* ---------- Pluggable extensions (need a provider: see @qora/core extensions) ---------- */

/** Live swap quote from a SwapProvider (e.g. `lifi()`); refetches every 15s. */
export function useSwapQuote(
  provider: SwapProvider | undefined,
  req: Partial<Omit<SwapQuoteRequest, 'taker'>> & { taker?: Address },
  opts: { refetchInterval?: number } = {},
) {
  const config = useConfig()
  const enabled = !!provider && !!req.sellToken && !!req.buyToken && !!req.sellAmount && req.sellAmount > 0n
  return useQuery(['swapQuote', provider?.id, req], () => getSwapQuote(config, provider!, req as SwapQuoteRequest), {
    enabled,
    refetchInterval: opts.refetchInterval ?? 15_000,
  })
}

export function useExecuteSwap() {
  const config = useConfig()
  const m = useMutation((p: { quote: SwapQuote; approval?: 'exact' | 'max' | 'skip' }) => executeSwap(config, p))
  return { ...m, executeSwap: m.mutate, executeSwapAsync: m.mutateAsync }
}

export function useOnramp(provider: OnrampProvider | undefined) {
  const account = useAccount()
  const m = useMutation((p: Partial<OnrampParams> = {}) => {
    if (!provider) throw new Error('No on-ramp provider configured')
    return openOnramp(provider, { address: account.address!, chainId: account.chainId!, ...p })
  })
  return { ...m, open: m.mutate, openAsync: m.mutateAsync }
}

/** Drive an embedded (email/social) wallet login, then connect it. */
export function useEmbeddedLogin(connectorId: string) {
  const config = useConfig()
  const connector = config.connectors.find((c) => c.id === connectorId) as (Connector & { embedded?: EmbeddedWalletProvider }) | undefined
  const login = useMutation(async (p: { method: AuthMethod; email?: string; phone?: string }) => {
    if (!connector?.embedded) throw new Error(`No embedded wallet connector "${connectorId}"`)
    const r = await connector.embedded.login(p)
    if (r.status === 'authenticated') await connect(config, { connector })
    return r
  })
  const verify = useMutation(async (code: string) => {
    await connector!.embedded!.verifyOtp!({ code })
    return connect(config, { connector: connector! })
  })
  return { connector, methods: connector?.embedded?.methods ?? [], login, verifyOtp: verify }
}
