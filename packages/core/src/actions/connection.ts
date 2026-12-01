import type { Address } from '@qora/utils'
import { type Chain, toAddEthereumChainParameter } from '../chains.js'
import type { Config } from '../config.js'
import { ChainNotConfiguredError, ConnectorNotConnectedError, QoraError, normalizeError } from '../errors.js'
import type { Connection, Connector, EIP1193Provider, Status } from '../types.js'

export async function connect(config: Config, params: { connector: Connector; chainId?: number }) {
  const { connector, chainId } = params
  const s = config.getState()
  if (s.connections.has(connector.uid) && s.current === connector.uid) {
    const c = s.connections.get(connector.uid)!
    return { accounts: c.accounts, chainId: c.chainId }
  }
  const prevStatus = s.status
  config.setState((x) => ({ ...x, status: 'connecting' }))
  try {
    const data = await connector.connect({ chainId })
    config.setState((x) => ({
      ...x,
      connections: new Map(x.connections).set(connector.uid, {
        accounts: data.accounts as Connection['accounts'],
        chainId: data.chainId,
        connector,
      }),
      current: connector.uid,
      chainId: data.chainId,
      status: 'connected',
    }))
    return data
  } catch (e) {
    config.setState((x) => ({ ...x, status: x.connections.size ? 'connected' : prevStatus === 'connected' ? 'disconnected' : 'disconnected' }))
    throw normalizeError(e)
  }
}

export async function disconnect(config: Config, params: { connector?: Connector } = {}) {
  const s = config.getState()
  const connector = params.connector ?? (s.current ? s.connections.get(s.current)?.connector : undefined)
  if (!connector) return
  try {
    await connector.disconnect()
  } finally {
    config.setState((x) => {
      const connections = new Map(x.connections)
      connections.delete(connector.uid)
      const current = x.current === connector.uid ? (connections.keys().next().value ?? null) : x.current
      return { ...x, connections, current, status: current ? 'connected' : 'disconnected' }
    })
    if (!config.getState().current) await config.storage.removeItem('recentConnectorId')
  }
}

const reconnecting = new WeakSet<Config>()
/** Restore previous sessions from storage (auto-reconnect). */
export async function reconnect(config: Config, params: { connectors?: readonly Connector[] } = {}) {
  if (reconnecting.has(config)) return []
  reconnecting.add(config)
  try {
    await config._internal.hydrated
    const { ids, current } = config._internal.persisted
    if (!ids.length && !current) return []
    const pool = params.connectors ?? config.connectors
    const ordered = [...pool].filter((c) => ids.includes(c.id) || c.id === current).sort((a) => (a.id === current ? -1 : 1))
    if (!ordered.length) return []
    if (config.getState().status !== 'connected') config.setState((x) => ({ ...x, status: 'reconnecting' }))
    const results: Connection[] = []
    for (const c of ordered) {
      if (config.getState().connections.has(c.uid)) continue
      try {
        if (!(await c.getProvider().catch(() => undefined))) continue
        if (!(await c.isAuthorized())) continue
        const data = await c.connect({ isReconnecting: true })
        if (!data.accounts.length) continue
        const conn = { accounts: data.accounts as Connection['accounts'], chainId: data.chainId, connector: c }
        results.push(conn)
        config.setState((x) => ({
          ...x,
          connections: new Map(x.connections).set(c.uid, conn),
          current: x.current ?? c.uid,
          chainId: x.current ? x.chainId : data.chainId,
          status: 'connected',
        }))
      } catch {}
    }
    config.setState((x) => ({ ...x, status: x.connections.size ? 'connected' : 'disconnected' }))
    return results
  } finally {
    reconnecting.delete(config)
  }
}

export interface GetAccountReturnType {
  address?: Address
  addresses?: readonly Address[]
  chainId?: number
  chain?: Chain
  connector?: Connector
  status: Status
  isConnected: boolean
  isConnecting: boolean
  isReconnecting: boolean
  isDisconnected: boolean
}

export function getAccount(config: Config): GetAccountReturnType {
  const s = config.getState()
  const conn = s.current ? s.connections.get(s.current) : undefined
  const status = s.status
  const base = {
    status,
    isConnected: status === 'connected',
    isConnecting: status === 'connecting',
    isReconnecting: status === 'reconnecting',
    isDisconnected: status === 'disconnected',
  }
  if (!conn) return base
  return {
    ...base,
    address: conn.accounts[0],
    addresses: conn.accounts,
    chainId: conn.chainId,
    chain: config.chains.find((c) => c.id === conn.chainId),
    connector: conn.connector,
  }
}

const accountEq = (a: GetAccountReturnType, b: GetAccountReturnType) =>
  a.address === b.address && a.chainId === b.chainId && a.status === b.status && a.connector === b.connector && a.addresses?.length === b.addresses?.length

export const watchAccount = (config: Config, p: { onChange: (a: GetAccountReturnType, prev: GetAccountReturnType) => void }) =>
  config.subscribe(() => getAccount(config), p.onChange, { equalityFn: accountEq })

export const getChainId = (config: Config): number => config.getState().chainId
export const watchChainId = (config: Config, p: { onChange: (id: number, prev: number) => void }) =>
  config.subscribe((s) => s.chainId, p.onChange)
export const getConnections = (config: Config) => [...config.getState().connections.values()]
export const getConnectors = (config: Config) => config.connectors
export const watchConnectors = (config: Config, p: { onChange: (c: readonly Connector[]) => void }) =>
  config._internal.connectorsChanged.on('change', p.onChange)
export const getChains = (config: Config) => config.chains

export async function switchChain(config: Config, params: { chainId: number; connector?: Connector }) {
  const chain = config.chains.find((c) => c.id === params.chainId)
  if (!chain) throw new ChainNotConfiguredError(params.chainId)
  const s = config.getState()
  const connector = params.connector ?? (s.current ? s.connections.get(s.current)?.connector : undefined)
  if (!connector) {
    config.setState((x) => ({ ...x, chainId: chain.id }))
    return chain
  }
  if (!connector.switchChain) throw new QoraError(`${connector.name} does not support switching chains`)
  try {
    const res = await connector.switchChain({ chainId: chain.id })
    config.setState((x) => {
      const conn = x.connections.get(connector.uid)
      const connections = conn ? new Map(x.connections).set(connector.uid, { ...conn, chainId: chain.id }) : x.connections
      return { ...x, connections, chainId: x.current === connector.uid ? chain.id : x.chainId }
    })
    return res
  } catch (e) {
    throw normalizeError(e)
  }
}

/** Ask the wallet to add a chain (EIP-3085) without switching qora state. */
export async function addChain(config: Config, params: { chain: Chain }) {
  const { provider } = await getConnectorClient(config)
  await provider.request({ method: 'wallet_addEthereumChain', params: [toAddEthereumChainParameter(params.chain)] })
}

export interface ConnectorClient {
  provider: EIP1193Provider
  account: Address
  chainId: number
  connector: Connector
}

/** Resolve the active wallet provider, optionally switching to `chainId` first. */
export async function getConnectorClient(config: Config, params: { chainId?: number; account?: Address; connector?: Connector } = {}): Promise<ConnectorClient> {
  const s = config.getState()
  const conn = params.connector
    ? s.connections.get(params.connector.uid)
    : s.current
      ? s.connections.get(s.current)
      : undefined
  if (!conn) throw new ConnectorNotConnectedError()
  if (params.chainId && params.chainId !== conn.chainId) await switchChain(config, { chainId: params.chainId, connector: conn.connector })
  const provider = await conn.connector.getProvider({ chainId: params.chainId ?? conn.chainId })
  if (!provider) throw new ConnectorNotConnectedError()
  const account = params.account ?? conn.accounts[0]
  return { provider, account, chainId: params.chainId ?? conn.chainId, connector: conn.connector }
}
