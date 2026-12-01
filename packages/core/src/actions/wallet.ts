import {
  type Abi,
  type Address,
  type Hex,
  type TypedData,
  createSiweMessage,
  encodeFunctionData,
  generateSiweNonce,
  numberToHex,
  serializeTypedData,
  hashMessage,
  stringToHex,
  toHex,
  verifyMessage,
  hexToBigInt,
  hexToNumber,
} from '@qora/utils'
import type { Config } from '../config.js'
import { QoraError, normalizeError } from '../errors.js'
import { getConnectorClient } from './connection.js'
import { getCode, readContract } from './read.js'

/** EIP-191 personal_sign. */
export async function signMessage(config: Config, p: { message: string | { raw: Hex | Uint8Array }; account?: Address }): Promise<Hex> {
  const client = await getConnectorClient(config, { account: p.account })
  const data = typeof p.message === 'string' ? stringToHex(p.message) : toHex(p.message.raw)
  try {
    return await client.provider.request({ method: 'personal_sign', params: [data, client.account] })
  } catch (e) {
    throw normalizeError(e)
  }
}

/** EIP-712 eth_signTypedData_v4. */
export async function signTypedData(config: Config, p: TypedData & { account?: Address }): Promise<Hex> {
  const client = await getConnectorClient(config, { account: p.account })
  const chainId = p.domain?.chainId
  if (chainId !== undefined && Number(chainId) !== client.chainId)
    throw new QoraError(`Typed data domain chainId ${chainId} does not match connected chain ${client.chainId}`)
  try {
    return await client.provider.request({ method: 'eth_signTypedData_v4', params: [client.account, serializeTypedData(p)] })
  } catch (e) {
    throw normalizeError(e)
  }
}

export interface SendTransactionParameters {
  to?: Address | null
  value?: bigint
  data?: Hex
  gas?: bigint
  gasPrice?: bigint
  maxFeePerGas?: bigint
  maxPriorityFeePerGas?: bigint
  nonce?: number
  chainId?: number
  account?: Address
}

export async function sendTransaction(config: Config, p: SendTransactionParameters): Promise<Hex> {
  const client = await getConnectorClient(config, { chainId: p.chainId, account: p.account })
  const tx: Record<string, string> = { from: client.account }
  if (p.to) tx.to = p.to
  if (p.data) tx.data = p.data
  if (p.value !== undefined) tx.value = numberToHex(p.value)
  if (p.gas !== undefined) tx.gas = numberToHex(p.gas)
  if (p.gasPrice !== undefined) tx.gasPrice = numberToHex(p.gasPrice)
  if (p.maxFeePerGas !== undefined) tx.maxFeePerGas = numberToHex(p.maxFeePerGas)
  if (p.maxPriorityFeePerGas !== undefined) tx.maxPriorityFeePerGas = numberToHex(p.maxPriorityFeePerGas)
  if (p.nonce !== undefined) tx.nonce = numberToHex(p.nonce)
  try {
    return await client.provider.request({ method: 'eth_sendTransaction', params: [tx] })
  } catch (e) {
    throw normalizeError(e)
  }
}

export interface WriteContractParameters extends Omit<SendTransactionParameters, 'to' | 'data'> {
  address: Address
  abi: Abi
  functionName: string
  args?: readonly unknown[]
}

export const writeContract = (config: Config, p: WriteContractParameters): Promise<Hex> =>
  sendTransaction(config, { ...p, to: p.address, data: encodeFunctionData(p) })

/** Simulate a write via eth_call from the connected account (surfaces revert reasons before signing). */
export async function simulateContract(config: Config, p: WriteContractParameters) {
  const client = await getConnectorClient(config, { account: p.account })
  const result = await readContract(config, { ...p, account: client.account, chainId: p.chainId ?? client.chainId })
  return { result, request: p }
}

/** EIP-747: suggest a token to the wallet. */
export async function watchAsset(config: Config, p: { address: Address; symbol: string; decimals: number; image?: string }) {
  const client = await getConnectorClient(config)
  return client.provider.request({ method: 'wallet_watchAsset', params: { type: 'ERC20', options: p } }) as Promise<boolean>
}

// ---------------------------------------------------------------------------
// EIP-5792 wallet call API

export interface Call {
  to?: Address
  data?: Hex
  value?: bigint
}
export type Capabilities = Record<string, Record<string, unknown>>

export async function getCapabilities(config: Config, p: { account?: Address; chainId?: number } = {}): Promise<Record<number, Capabilities>> {
  const client = await getConnectorClient(config)
  const params: unknown[] = [p.account ?? client.account]
  if (p.chainId) params.push([numberToHex(p.chainId)])
  const raw = (await client.provider.request({ method: 'wallet_getCapabilities', params })) as Record<string, Capabilities>
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [hexToNumber(k as Hex), v]))
}

export async function sendCalls(
  config: Config,
  p: { calls: readonly Call[]; chainId?: number; account?: Address; capabilities?: Capabilities; atomicRequired?: boolean; id?: string },
): Promise<{ id: string; capabilities?: Capabilities }> {
  const c = await getConnectorClient(config, { chainId: p.chainId, account: p.account })
  const payload = {
    version: '2.0.0',
    id: p.id,
    from: c.account,
    chainId: numberToHex(p.chainId ?? c.chainId),
    atomicRequired: p.atomicRequired ?? false,
    calls: p.calls.map((x) => ({ to: x.to, data: x.data, value: x.value !== undefined ? numberToHex(x.value) : undefined })),
    capabilities: p.capabilities,
  }
  try {
    const r = await c.provider.request({ method: 'wallet_sendCalls', params: [payload] })
    return typeof r === 'string' ? { id: r } : r
  } catch (e) {
    throw normalizeError(e)
  }
}

export interface CallsStatus {
  id: string
  chainId: number
  status: 'pending' | 'success' | 'failure' | 'partial' | 'unknown'
  statusCode: number
  atomic: boolean
  receipts?: { status: 'success' | 'reverted'; transactionHash: Hex; blockNumber: bigint; gasUsed: bigint }[]
}

export async function getCallsStatus(config: Config, p: { id: string }): Promise<CallsStatus> {
  const c = await getConnectorClient(config)
  const r = await c.provider.request({ method: 'wallet_getCallsStatus', params: [p.id] })
  const code: number = typeof r.status === 'number' ? r.status : r.status === 'CONFIRMED' ? 200 : 100
  const status = code >= 100 && code < 200 ? 'pending' : code >= 200 && code < 300 ? 'success' : code >= 600 ? 'partial' : code >= 400 ? 'failure' : 'unknown'
  return {
    id: p.id,
    chainId: r.chainId ? hexToNumber(r.chainId) : c.chainId,
    status,
    statusCode: code,
    atomic: !!r.atomic,
    receipts: r.receipts?.map((x: any) => ({
      status: x.status === '0x1' || x.status === 'success' ? 'success' : 'reverted',
      transactionHash: x.transactionHash,
      blockNumber: hexToBigInt(x.blockNumber),
      gasUsed: hexToBigInt(x.gasUsed),
    })),
  }
}

export async function waitForCallsStatus(config: Config, p: { id: string; pollingInterval?: number; timeout?: number }): Promise<CallsStatus> {
  const start = Date.now()
  for (;;) {
    const s = await getCallsStatus(config, p)
    if (s.status !== 'pending') return s
    if (Date.now() - start > (p.timeout ?? 120_000)) throw new QoraError('Timed out waiting for calls status')
    await new Promise((r) => setTimeout(r, p.pollingInterval ?? 2_000))
  }
}

export async function showCallsStatus(config: Config, p: { id: string }) {
  const c = await getConnectorClient(config)
  await c.provider.request({ method: 'wallet_showCallsStatus', params: [p.id] })
}

// ---------------------------------------------------------------------------
// SIWE

export interface SignInParameters {
  domain?: string
  uri?: string
  statement?: string
  nonce?: string
  expirationTime?: Date
  resources?: string[]
  requestId?: string
}

/**
 * Sign-In with Ethereum (EIP-4361). Returns the message and signature; verify on your server
 * (EOAs are verified locally here; smart accounts via ERC-1271 isValidSignature).
 */
export async function signInWithEthereum(config: Config, p: SignInParameters = {}) {
  const client = await getConnectorClient(config)
  const loc = typeof location !== 'undefined' ? location : undefined
  const message = createSiweMessage({
    domain: p.domain ?? loc?.host ?? 'localhost',
    uri: p.uri ?? loc?.origin ?? 'http://localhost',
    address: client.account,
    chainId: client.chainId,
    nonce: p.nonce ?? generateSiweNonce(),
    statement: p.statement,
    expirationTime: p.expirationTime,
    resources: p.resources,
    requestId: p.requestId,
    version: '1',
  })
  const signature = await signMessage(config, { message })
  let valid = verifyMessage({ address: client.account, message, signature })
  if (!valid) valid = await verifyErc1271(config, client.account, message, signature, client.chainId)
  return { message, signature, address: client.account, chainId: client.chainId, valid }
}

const ERC1271: Abi = [
  { type: 'function', name: 'isValidSignature', stateMutability: 'view', inputs: [{ type: 'bytes32' }, { type: 'bytes' }], outputs: [{ type: 'bytes4' }] },
]

async function verifyErc1271(config: Config, address: Address, message: string, signature: Hex, chainId: number) {
  try {
    const code = await getCode(config, { address, chainId })
    if (code === '0x') return false
    const r = await readContract(config, { address, abi: ERC1271, functionName: 'isValidSignature', args: [hashMessage(message), signature], chainId })
    return r === '0x1626ba7e'
  } catch {
    return false
  }
}
