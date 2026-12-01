import { type Transport, http } from '@qora/utils'
import type { Chain } from './chains.js'
import { createEmitter } from './emitter.js'
import { createProviderStore, type ProviderStore } from './eip6963.js'
import { injected } from './injected.js'
import { reconnect } from './actions/connection.js'
import { type BaseStorage, type Storage, createStorage } from './storage.js'
import type { CcipRequest } from './ccip.js'
import type { Connection, Connector, ConnectorEvents, CreateConnectorFn, State } from './types.js'

export interface CreateConfigParameters {
  chains: readonly [Chain, ...Chain[]]
  connectors?: CreateConnectorFn[]
  /** Per-chain read transports. Defaults to `http(chain.rpcUrls.default.http[0])`. */
  transports?: Record<number, Transport>
  /** Storage for session persistence. `null` disables persistence. */
  storage?: Storage | BaseStorage | null
  /** Auto-add every EIP-6963 announced wallet as an injected connector (default true). */
  multiInjectedProviderDiscovery?: boolean
  /** Skip auto-reconnect on creation (call `reconnect(config)` yourself, e.g. after hydration). */
  ssr?: boolean
  /** EIP-3668 CCIP-Read for `call`/`readContract` (default on). `false` disables; `request` overrides the gateway fetch. */
  ccipRead?: false | { request?: CcipRequest }
}

type Listener<T> = (selected: T, prev: T) => void

export interface Config {
  readonly chains: readonly [Chain, ...Chain[]]
  readonly connectors: readonly Connector[]
  readonly storage: Storage
  readonly providerStore?: ProviderStore
  readonly ccipRead: false | { request?: CcipRequest }
  getState(): State
  setState(updater: State | ((s: State) => State)): void
  subscribe<T>(selector: (s: State) => T, listener: Listener<T>, opts?: { fireImmediately?: boolean; equalityFn?: (a: T, b: T) => boolean }): () => void
  getTransport(chainId?: number): Transport
  /** Add a connector at runtime (plugin API). */
  addConnector(fn: CreateConnectorFn): Connector
  readonly _internal: {
    hydrated: Promise<void>
    ssr: boolean
    connectorsChanged: ReturnType<typeof createEmitter<{ change: readonly Connector[] }>>
    persisted: { current: string | null; ids: string[] }
    onNewConnector?: (c: Connector) => void
  }
}

const isStorage = (s: unknown): s is Storage => !!s && typeof (s as Storage).key === 'string'

let uidCounter = 0
const uid = () => `${Date.now().toString(36)}${(uidCounter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** Create a qora config: the framework-agnostic store at the heart of every adapter. */
export function createConfig(params: CreateConfigParameters): Config {
  const { chains, multiInjectedProviderDiscovery = true, ssr = false } = params
  const storage: Storage =
    params.storage === null
      ? createStorage({ storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } })
      : isStorage(params.storage)
        ? params.storage
        : createStorage({ storage: params.storage })
  const transports = new Map<number, Transport>()
  const connectorsChanged = createEmitter<{ change: readonly Connector[] }>()

  let state: State = { chainId: chains[0].id, connections: new Map(), current: null, status: 'disconnected' }
  const listeners = new Set<() => void>()
  const connectors: Connector[] = []
  const persisted = { current: null as string | null, ids: [] as string[] }

  const getState = () => state
  const setState: Config['setState'] = (u) => {
    const next = typeof u === 'function' ? u(state) : u
    if (next === state) return
    state = next
    listeners.forEach((l) => l())
    void persist()
  }

  async function persist() {
    const current = state.current ? (state.connections.get(state.current)?.connector.id ?? null) : null
    const ids = [...state.connections.values()].map((c) => c.connector.id)
    if (state.status === 'reconnecting' || state.status === 'connecting') return
    await storage.setItem('store', { chainId: state.chainId, current, ids })
    if (current) await storage.setItem('recentConnectorId', current)
  }

  const subscribe: Config['subscribe'] = (selector, listener, opts = {}) => {
    const eq = opts.equalityFn ?? Object.is
    let prev = selector(state)
    if (opts.fireImmediately) listener(prev, prev)
    const fn = () => {
      const next = selector(state)
      if (eq(next, prev)) return
      const p = prev
      prev = next
      listener(next, p)
    }
    listeners.add(fn)
    return () => listeners.delete(fn)
  }

  function onChange(c: Connector, data: ConnectorEvents['change']) {
    setState((s) => {
      const conn = s.connections.get(c.uid)
      if (!conn) return s
      const next: Connection = {
        ...conn,
        accounts: (data.accounts ?? conn.accounts) as Connection['accounts'],
        chainId: data.chainId ?? conn.chainId,
      }
      const connections = new Map(s.connections).set(c.uid, next)
      return { ...s, connections, chainId: s.current === c.uid && data.chainId ? data.chainId : s.chainId }
    })
  }
  function onConnect(c: Connector, data: ConnectorEvents['connect']) {
    if (!data.accounts.length) return
    setState((s) => {
      const connections = new Map(s.connections).set(c.uid, { accounts: data.accounts as Connection['accounts'], chainId: data.chainId, connector: c })
      return { ...s, connections, current: c.uid, chainId: data.chainId, status: 'connected' }
    })
  }
  function onDisconnect(c: Connector) {
    setState((s) => {
      if (!s.connections.has(c.uid)) return s
      const connections = new Map(s.connections)
      connections.delete(c.uid)
      const nextCurrent = s.current === c.uid ? (connections.keys().next().value ?? null) : s.current
      return { ...s, connections, current: nextCurrent, status: nextCurrent ? 'connected' : 'disconnected' }
    })
  }

  function setup(fn: CreateConnectorFn): Connector {
    const emitter = createEmitter<ConnectorEvents>()
    const impl = fn({ chains, emitter, storage })
    const c = Object.assign(impl, { uid: uid(), emitter }) as Connector
    emitter.on('change', (d) => onChange(c, d))
    emitter.on('connect', (d) => onConnect(c, d))
    emitter.on('disconnect', () => onDisconnect(c))
    void c.setup?.()
    return c
  }

  const addConnector = (fn: CreateConnectorFn) => {
    const c = setup(fn)
    const existing = connectors.findIndex((x) => x.id === c.id)
    if (existing >= 0) connectors.splice(existing, 1, c)
    else connectors.push(c)
    connectorsChanged.emit('change', [...connectors])
    if (configReady) config._internal.onNewConnector?.(c)
    return c
  }

  let configReady = false
  for (const fn of params.connectors ?? []) connectors.push(setup(fn))

  let providerStore: ProviderStore | undefined
  const config: Config = {
    ccipRead: params.ccipRead ?? {},
    chains,
    get connectors() {
      return connectors
    },
    storage,
    get providerStore() {
      return providerStore
    },
    getState,
    setState,
    subscribe,
    getTransport(chainId = state.chainId) {
      let t = transports.get(chainId) ?? params.transports?.[chainId]
      if (!t) {
        const chain = chains.find((c) => c.id === chainId)
        if (!chain) throw new Error(`Chain ${chainId} not configured`)
        t = http(chain.rpcUrls.default.http[0]!, { batch: true })
      }
      transports.set(chainId, t)
      return t
    },
    addConnector,
    _internal: { hydrated: Promise.resolve(), ssr, connectorsChanged, persisted },
  }

  config._internal.hydrated = (async () => {
    const saved = await storage.getItem<{ chainId: number; current: string | null; ids: string[] }>('store')
    if (saved) {
      persisted.current = saved.current
      persisted.ids = saved.ids ?? []
      if (chains.some((c) => c.id === saved.chainId)) state = { ...state, chainId: saved.chainId }
    }
  })()

  config._internal.onNewConnector = (c) => {
    // Late EIP-6963 announcements: restore a persisted session for that wallet.
    void config._internal.hydrated.then(() => {
      const { ids } = persisted
      const s = config.getState()
      if (ids.includes(c.id) && ![...s.connections.values()].some((x) => x.connector.id === c.id)) void reconnect(config, { connectors: [c] })
    })
  }
  configReady = true
  if (multiInjectedProviderDiscovery && typeof window !== 'undefined') {
    providerStore = createProviderStore()
    providerStore.subscribe(
      (all) => {
        for (const d of all) {
          const rdns = d.info.rdns
          const dupe = connectors.some((c) => c.id === rdns || (Array.isArray(c.rdns) ? c.rdns.includes(rdns) : c.rdns === rdns))
          if (dupe) continue
          addConnector(injected({ target: { id: rdns, rdns, name: d.info.name, icon: d.info.icon, provider: d.provider } }))
        }
      },
      { emitImmediately: true },
    )
  }

  if (!ssr && typeof window !== 'undefined') queueMicrotask(() => void reconnect(config))

  return config
}
