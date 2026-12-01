import type { Address } from '@qora/utils'
import type { Chain } from './chains.js'
import type { Emitter } from './emitter.js'
import type { Storage } from './storage.js'

export interface EIP1193Provider {
  request(args: { method: string; params?: readonly unknown[] | object }): Promise<any>
  on?(event: string, listener: (...args: any[]) => void): void
  removeListener?(event: string, listener: (...args: any[]) => void): void
  [key: string]: any
}

export type ConnectorEvents = {
  change: { accounts?: readonly Address[]; chainId?: number }
  connect: { accounts: readonly Address[]; chainId: number }
  disconnect: undefined
  /** Out-of-band messages, e.g. `{ type: 'display_uri', data: 'wc:…' }` for QR flows. */
  message: { type: string; data?: unknown }
  error: Error
}

export interface ConnectorContext {
  chains: readonly [Chain, ...Chain[]]
  emitter: Emitter<ConnectorEvents>
  storage: Storage
}

export interface ConnectResult {
  accounts: readonly Address[]
  chainId: number
}

/** The contract every wallet connector implements (the plugin API). */
export interface ConnectorImpl {
  id: string
  name: string
  type: string
  icon?: string
  rdns?: string | readonly string[]
  /** Optional: true when this connector can connect without a QR/redirect (e.g. installed extension). */
  installed?: boolean
  /** Optional: false when the connector can't work in this environment (e.g. Safe outside its iframe). UIs hide it. */
  ready?: boolean
  setup?(): Promise<void>
  connect(params?: { chainId?: number; isReconnecting?: boolean }): Promise<ConnectResult>
  disconnect(): Promise<void>
  getAccounts(): Promise<readonly Address[]>
  getChainId(): Promise<number>
  getProvider(params?: { chainId?: number }): Promise<EIP1193Provider | undefined>
  isAuthorized(): Promise<boolean>
  switchChain?(params: { chainId: number }): Promise<Chain>
}

export interface Connector extends ConnectorImpl {
  uid: string
  emitter: Emitter<ConnectorEvents>
}

/** A connector factory — call it with the config context to get a connector. */
export type CreateConnectorFn = (ctx: ConnectorContext) => ConnectorImpl

/** Helper for authoring connectors with full typing. */
export const createConnector = (fn: CreateConnectorFn): CreateConnectorFn => fn

export interface Connection {
  accounts: readonly [Address, ...Address[]]
  chainId: number
  connector: Connector
}

export type Status = 'connected' | 'connecting' | 'reconnecting' | 'disconnected'

export interface State {
  chainId: number
  connections: Map<string, Connection>
  current: string | null
  status: Status
}
