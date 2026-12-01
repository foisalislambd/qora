import { type Address, type Hex, type Transport, http, QoraError, TimeoutError, numberToHex } from '@qora/utils'
import { type UserOperation, type EntryPointVersion, ENTRY_POINTS, formatUserOperationRequest, parseUserOperation } from './userop.js'

export interface UserOperationGasEstimate {
  preVerificationGas: bigint
  verificationGasLimit: bigint
  callGasLimit: bigint
  paymasterVerificationGasLimit?: bigint
  paymasterPostOpGasLimit?: bigint
}

export interface UserOperationReceipt {
  userOpHash: Hex
  entryPoint: Address
  sender: Address
  nonce: bigint
  paymaster?: Address
  actualGasCost: bigint
  actualGasUsed: bigint
  success: boolean
  reason?: string
  logs: unknown[]
  receipt: { transactionHash: Hex; blockNumber: bigint; blockHash: Hex; status: string; [k: string]: unknown }
}

export class UserOperationExecutionError extends QoraError {
  override name = 'UserOperationExecutionError'
}
export class WaitForUserOperationReceiptTimeoutError extends TimeoutError {
  override name = 'WaitForUserOperationReceiptTimeoutError'
  hash: Hex
  constructor(hash: Hex, ms: number) {
    super(`Waiting for user operation ${hash}`, ms)
    this.hash = hash
  }
}

const big = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? BigInt(v) : (v as bigint | undefined))

export interface BundlerClientOptions {
  /** Bundler RPC URL (Pimlico, Alchemy, Biconomy, Candide, Etherspot, Stackup, self-hosted…) or a transport. */
  transport: Transport | string
  entryPointVersion?: EntryPointVersion
  entryPointAddress?: Address
}

/** ERC-4337 bundler JSON-RPC client (eth_* user-operation namespace). */
export function createBundlerClient(opts: BundlerClientOptions) {
  const transport = typeof opts.transport === 'string' ? http(opts.transport, { retryCount: 0 }) : opts.transport
  const entryPointVersion = opts.entryPointVersion ?? '0.7'
  const entryPoint = opts.entryPointAddress ?? ENTRY_POINTS[entryPointVersion]
  const rpc = async <T>(method: string, params: unknown[]): Promise<T> => {
    try {
      return await transport.request<T>({ method, params })
    } catch (e) {
      const err = e as { message?: string; code?: number }
      throw new UserOperationExecutionError(`${method} failed`, { cause: e, code: err?.code })
    }
  }
  const client = {
    transport,
    entryPoint,
    entryPointVersion,
    async sendUserOperation(op: UserOperation): Promise<Hex> {
      return rpc<Hex>('eth_sendUserOperation', [formatUserOperationRequest(op), entryPoint])
    },
    async estimateUserOperationGas(op: Partial<UserOperation>, stateOverride?: Record<string, unknown>): Promise<UserOperationGasEstimate> {
      const params: unknown[] = [formatUserOperationRequest(op), entryPoint]
      if (stateOverride) params.push(stateOverride)
      const r = await rpc<Record<string, string>>('eth_estimateUserOperationGas', params)
      const out: UserOperationGasEstimate = {
        preVerificationGas: BigInt(r.preVerificationGas!),
        verificationGasLimit: BigInt(r.verificationGasLimit!),
        callGasLimit: BigInt(r.callGasLimit!),
      }
      if (r.paymasterVerificationGasLimit) out.paymasterVerificationGasLimit = BigInt(r.paymasterVerificationGasLimit)
      if (r.paymasterPostOpGasLimit) out.paymasterPostOpGasLimit = BigInt(r.paymasterPostOpGasLimit)
      return out
    },
    async getUserOperationByHash(hash: Hex) {
      const r = await rpc<Record<string, unknown> | null>('eth_getUserOperationByHash', [hash])
      if (!r) return null
      return { ...r, userOperation: parseUserOperation(r.userOperation as Record<string, unknown>), blockNumber: big(r.blockNumber) }
    },
    async getUserOperationReceipt(hash: Hex): Promise<UserOperationReceipt | null> {
      const r = await rpc<Record<string, unknown> | null>('eth_getUserOperationReceipt', [hash])
      if (!r) return null
      const rc = (r.receipt ?? {}) as Record<string, unknown>
      return {
        ...(r as object),
        nonce: big(r.nonce)!,
        actualGasCost: big(r.actualGasCost)!,
        actualGasUsed: big(r.actualGasUsed)!,
        success: r.success === true || r.success === 'true',
        receipt: { ...rc, blockNumber: big(rc.blockNumber)! },
      } as UserOperationReceipt
    },
    supportedEntryPoints: () => rpc<Address[]>('eth_supportedEntryPoints', []),
    chainId: async () => Number(await rpc<Hex>('eth_chainId', [])),
    /** Pimlico/Alchemy-style gas price helpers are vendor-specific; pass `getGasPrice` to prepareUserOperation instead. */
    async waitForUserOperationReceipt(hash: Hex, { pollingInterval = 1000, timeout = 120_000 } = {}): Promise<UserOperationReceipt> {
      const start = Date.now()
      for (;;) {
        const r = await client.getUserOperationReceipt(hash).catch(() => null)
        if (r) return r
        if (Date.now() - start + pollingInterval > timeout) throw new WaitForUserOperationReceiptTimeoutError(hash, timeout)
        await new Promise((res) => setTimeout(res, pollingInterval))
      }
    },
  }
  return client
}
export type BundlerClient = ReturnType<typeof createBundlerClient>

/** ERC-7677 paymaster web service client (pm_getPaymasterStubData / pm_getPaymasterData). */
export function createPaymasterClient(opts: { transport: Transport | string; context?: Record<string, unknown> }) {
  const transport = typeof opts.transport === 'string' ? http(opts.transport, { retryCount: 0 }) : opts.transport
  type R = {
    paymaster?: Address
    paymasterData?: Hex
    paymasterAndData?: Hex
    paymasterVerificationGasLimit?: Hex
    paymasterPostOpGasLimit?: Hex
    sponsor?: { name: string; icon?: string }
    isFinal?: boolean
  }
  const parse = (r: R) => ({
    ...r,
    paymasterVerificationGasLimit: r.paymasterVerificationGasLimit ? BigInt(r.paymasterVerificationGasLimit) : undefined,
    paymasterPostOpGasLimit: r.paymasterPostOpGasLimit ? BigInt(r.paymasterPostOpGasLimit) : undefined,
  })
  const call =
    (method: string) =>
    async (op: Partial<UserOperation>, entryPoint: Address, chainId: number, context = opts.context) =>
      parse(await transport.request<R>({ method, params: [formatUserOperationRequest(op), entryPoint, numberToHex(chainId), context ?? {}] }))
  return { getPaymasterStubData: call('pm_getPaymasterStubData'), getPaymasterData: call('pm_getPaymasterData') }
}
export type PaymasterClient = ReturnType<typeof createPaymasterClient>
