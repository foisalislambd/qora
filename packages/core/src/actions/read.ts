import {
  type Abi,
  type Address,
  type Hex,
  decodeErrorResult,
  decodeFunctionResult,
  encodeFunctionData,
  formatUnits,
  hexToBigInt,
  hexToNumber,
  numberToHex,
  RpcError,
} from '@qora/utils'
import { offchainLookup, OFFCHAIN_LOOKUP_SELECTOR, revertData } from '../ccip.js'
import type { Config } from '../config.js'
import { QoraError } from '../errors.js'

const rpc = <T>(config: Config, chainId: number | undefined, method: string, params: unknown[] = []) =>
  config.getTransport(chainId).request<T>({ method, params })

export type BlockTag = 'latest' | 'pending' | 'safe' | 'finalized' | 'earliest'

export interface CallParameters {
  to: Address
  data?: Hex
  from?: Address
  value?: bigint
  chainId?: number
  blockTag?: BlockTag
  /** Per-call override of the config's CCIP-Read setting. */
  ccipRead?: boolean
}

/** `eth_call`, with transparent EIP-3668 CCIP-Read (OffchainLookup) handling. */
export async function call(config: Config, p: CallParameters): Promise<Hex> {
  const raw = (to: Address, data?: Hex) => {
    const tx: Record<string, string> = { to }
    if (data) tx.data = data
    if (p.from) tx.from = p.from
    if (p.value) tx.value = numberToHex(p.value)
    return rpc<Hex>(config, p.chainId, 'eth_call', [tx, p.blockTag ?? 'latest'])
  }
  try {
    return await raw(p.to, p.data)
  } catch (e) {
    const ccip = config.ccipRead
    const rd = revertData(e)
    if (ccip === false || p.ccipRead === false || rd?.slice(0, 10).toLowerCase() !== OFFCHAIN_LOOKUP_SELECTOR) throw e
    return offchainLookup({ to: p.to, data: rd!, doCall: (to, data) => raw(to, data), request: ccip.request })
  }
}

export interface ReadContractParameters {
  address: Address
  abi: Abi
  functionName: string
  args?: readonly unknown[]
  chainId?: number
  account?: Address
  blockTag?: BlockTag
}

export class ContractFunctionRevertedError extends QoraError {
  reason?: string
  constructor(fn: string, reason?: string, cause?: unknown) {
    super(`Contract function "${fn}" reverted${reason ? `: ${reason}` : ''}`, { cause })
    this.name = 'ContractFunctionRevertedError'
    this.reason = reason
  }
}

function revertReason(e: unknown, abi: Abi): string | undefined {
  const data = (e as RpcError)?.data as Hex | { data?: Hex } | undefined
  const hex = typeof data === 'string' ? data : data?.data
  if (!hex || hex.length < 10) return undefined
  try {
    const d = decodeErrorResult({ data: hex, abi })
    return `${d.errorName}(${d.args.map(String).join(', ')})`
  } catch {
    return undefined
  }
}

export async function readContract(config: Config, p: ReadContractParameters): Promise<unknown> {
  const data = encodeFunctionData({ abi: p.abi, functionName: p.functionName, args: p.args })
  try {
    const res = await call(config, { to: p.address, data, from: p.account, chainId: p.chainId, blockTag: p.blockTag })
    return decodeFunctionResult({ abi: p.abi, functionName: p.functionName, data: res, args: p.args })
  } catch (e) {
    if (e instanceof RpcError && (e.code === 3 || e.code === -32000)) throw new ContractFunctionRevertedError(p.functionName, revertReason(e, p.abi), e)
    throw e
  }
}

const MULTICALL3_ABI: Abi = [
  {
    type: 'function',
    name: 'aggregate3',
    stateMutability: 'payable',
    inputs: [
      {
        name: 'calls',
        type: 'tuple[]',
        components: [
          { name: 'target', type: 'address' },
          { name: 'allowFailure', type: 'bool' },
          { name: 'callData', type: 'bytes' },
        ],
      },
    ],
    outputs: [
      {
        name: 'returnData',
        type: 'tuple[]',
        components: [
          { name: 'success', type: 'bool' },
          { name: 'returnData', type: 'bytes' },
        ],
      },
    ],
  },
]

/** Batch many reads into one Multicall3 `aggregate3` call. */
export async function multicall(
  config: Config,
  p: { contracts: readonly Omit<ReadContractParameters, 'chainId'>[]; chainId?: number; allowFailure?: boolean },
): Promise<({ status: 'success'; result: unknown } | { status: 'failure'; error: Error })[]> {
  const chainId = p.chainId ?? config.getState().chainId
  const chain = config.chains.find((c) => c.id === chainId)
  const mc = chain?.contracts?.multicall3?.address
  const allowFailure = p.allowFailure ?? true
  if (!mc) {
    return Promise.all(
      p.contracts.map((c) =>
        readContract(config, { ...c, chainId }).then(
          (result) => ({ status: 'success' as const, result }),
          (error) => {
            if (!allowFailure) throw error
            return { status: 'failure' as const, error }
          },
        ),
      ),
    )
  }
  const calls = p.contracts.map((c) => ({ target: c.address, allowFailure, callData: encodeFunctionData(c) }))
  const res = (await readContract(config, { address: mc, abi: MULTICALL3_ABI, functionName: 'aggregate3', args: [calls], chainId })) as {
    success: boolean
    returnData: Hex
  }[]
  return res.map((r, i) => {
    const c = p.contracts[i]!
    if (!r.success) return { status: 'failure' as const, error: new ContractFunctionRevertedError(c.functionName, revertReason({ data: r.returnData }, c.abi)) }
    try {
      return { status: 'success' as const, result: decodeFunctionResult({ abi: c.abi, functionName: c.functionName, data: r.returnData, args: c.args }) }
    } catch (error) {
      return { status: 'failure' as const, error: error as Error }
    }
  })
}

const ERC20_ABI: Abi = [
  { type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'decimals', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint8' }] },
  { type: 'function', name: 'symbol', stateMutability: 'view', inputs: [], outputs: [{ type: 'string' }] },
]

export interface GetBalanceReturnType {
  value: bigint
  decimals: number
  symbol: string
  formatted: string
}

/** Native or ERC-20 balance. */
export async function getBalance(
  config: Config,
  p: { address: Address; chainId?: number; token?: Address; blockTag?: BlockTag },
): Promise<GetBalanceReturnType> {
  const chainId = p.chainId ?? config.getState().chainId
  if (p.token) {
    const [value, decimals, symbol] = (await Promise.all([
      readContract(config, { address: p.token, abi: ERC20_ABI, functionName: 'balanceOf', args: [p.address], chainId }),
      readContract(config, { address: p.token, abi: ERC20_ABI, functionName: 'decimals', chainId }),
      readContract(config, { address: p.token, abi: ERC20_ABI, functionName: 'symbol', chainId }),
    ])) as [bigint, bigint, string]
    return { value, decimals: Number(decimals), symbol, formatted: formatUnits(value, Number(decimals)) }
  }
  const chain = config.chains.find((c) => c.id === chainId)
  const hex = await rpc<Hex>(config, chainId, 'eth_getBalance', [p.address, p.blockTag ?? 'latest'])
  const value = hexToBigInt(hex)
  const decimals = chain?.nativeCurrency.decimals ?? 18
  return { value, decimals, symbol: chain?.nativeCurrency.symbol ?? 'ETH', formatted: formatUnits(value, decimals) }
}

export const getBlockNumber = async (config: Config, p: { chainId?: number } = {}) => hexToBigInt(await rpc<Hex>(config, p.chainId, 'eth_blockNumber'))

export const getGasPrice = async (config: Config, p: { chainId?: number } = {}) => hexToBigInt(await rpc<Hex>(config, p.chainId, 'eth_gasPrice'))

export const getTransactionCount = async (config: Config, p: { address: Address; chainId?: number; blockTag?: BlockTag }) =>
  hexToNumber(await rpc<Hex>(config, p.chainId, 'eth_getTransactionCount', [p.address, p.blockTag ?? 'pending']))

export const getCode = (config: Config, p: { address: Address; chainId?: number }) => rpc<Hex>(config, p.chainId, 'eth_getCode', [p.address, 'latest'])

export async function estimateGas(config: Config, p: CallParameters & { account?: Address }): Promise<bigint> {
  const tx: Record<string, string> = { to: p.to }
  if (p.data) tx.data = p.data
  if (p.account ?? p.from) tx.from = (p.account ?? p.from)!
  if (p.value) tx.value = numberToHex(p.value)
  return hexToBigInt(await rpc<Hex>(config, p.chainId, 'eth_estimateGas', [tx]))
}

export interface TransactionReceipt {
  transactionHash: Hex
  blockNumber: bigint
  blockHash: Hex
  status: 'success' | 'reverted'
  from: Address
  to: Address | null
  contractAddress: Address | null
  gasUsed: bigint
  effectiveGasPrice: bigint
  logs: { address: Address; topics: Hex[]; data: Hex; logIndex: number }[]
}

function formatReceipt(r: any): TransactionReceipt {
  return {
    transactionHash: r.transactionHash,
    blockHash: r.blockHash,
    blockNumber: hexToBigInt(r.blockNumber),
    status: r.status === '0x1' ? 'success' : 'reverted',
    from: r.from,
    to: r.to ?? null,
    contractAddress: r.contractAddress ?? null,
    gasUsed: hexToBigInt(r.gasUsed),
    effectiveGasPrice: r.effectiveGasPrice ? hexToBigInt(r.effectiveGasPrice) : 0n,
    logs: (r.logs ?? []).map((l: any) => ({ ...l, logIndex: hexToNumber(l.logIndex) })),
  }
}

export async function getTransactionReceipt(config: Config, p: { hash: Hex; chainId?: number }): Promise<TransactionReceipt | null> {
  const r = await rpc<any>(config, p.chainId, 'eth_getTransactionReceipt', [p.hash])
  return r ? formatReceipt(r) : null
}

/** Poll until the transaction is mined with `confirmations` blocks on top. */
export async function waitForTransactionReceipt(
  config: Config,
  p: { hash: Hex; chainId?: number; confirmations?: number; pollingInterval?: number; timeout?: number },
): Promise<TransactionReceipt> {
  const { confirmations = 1, pollingInterval = 2_000, timeout = 180_000 } = p
  const started = Date.now()
  for (;;) {
    const receipt = await getTransactionReceipt(config, p).catch(() => null)
    if (receipt) {
      if (confirmations <= 1) return receipt
      const head = await getBlockNumber(config, { chainId: p.chainId })
      if (head - receipt.blockNumber + 1n >= BigInt(confirmations)) return receipt
    }
    if (Date.now() - started > timeout) throw new QoraError(`Timed out waiting for transaction ${p.hash}`)
    await new Promise((r) => setTimeout(r, pollingInterval))
  }
}

/** Poll the block number and call `onBlockNumber` on change. Returns unwatch. */
export function watchBlockNumber(config: Config, p: { onBlockNumber: (n: bigint) => void; chainId?: number; pollingInterval?: number }) {
  let last: bigint | undefined
  let active = true
  const tick = async () => {
    if (!active) return
    try {
      const n = await getBlockNumber(config, { chainId: p.chainId })
      if (n !== last) p.onBlockNumber((last = n))
    } catch {}
    if (active) setTimeout(tick, p.pollingInterval ?? 4_000)
  }
  void tick()
  return () => void (active = false)
}
