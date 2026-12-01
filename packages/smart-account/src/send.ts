import { type Hex, type SignedAuthorization, hexToBigInt, hexToNumber, QoraError } from '@qora/utils'
import type { BundlerClient, PaymasterClient, UserOperationReceipt } from './bundler.js'
import type { Call, SmartAccount } from './account.js'
import type { UserOperation } from './userop.js'

export interface GasPrice {
  maxFeePerGas: bigint
  maxPriorityFeePerGas: bigint
}

export interface PrepareUserOperationParams {
  account: SmartAccount
  bundler: BundlerClient
  calls: Call[]
  chainId?: number
  /** ERC-7677 paymaster for sponsored gas. */
  paymaster?: PaymasterClient
  paymasterContext?: Record<string, unknown>
  /** Override fees, or supply a vendor gas-price oracle (e.g. `pimlico_getUserOperationGasPrice`). */
  gasPrice?: GasPrice | (() => Promise<GasPrice>)
  nonceKey?: bigint
  /** Multiply bundler gas estimates (basis points; 10000 = 1×). Default 11000. */
  gasBufferBps?: number
  /** EIP-7702: a pre-signed authorization; otherwise one is signed with `account.owner.signAuthorization` when not yet delegated. */
  authorization?: SignedAuthorization
}

/** Default fee oracle: priority = eth_maxPriorityFeePerGas, max = 2·baseFee + priority. */
export async function estimateFees(account: SmartAccount): Promise<GasPrice> {
  const [tip, block] = await Promise.all([
    account.client.request<Hex>({ method: 'eth_maxPriorityFeePerGas', params: [] }).catch(() => '0x3b9aca00' as Hex),
    account.client.request<{ baseFeePerGas?: Hex }>({ method: 'eth_getBlockByNumber', params: ['latest', false] }),
  ])
  const priority = hexToBigInt(tip)
  const base = block.baseFeePerGas ? hexToBigInt(block.baseFeePerGas) : 0n
  return { maxPriorityFeePerGas: priority, maxFeePerGas: base * 2n + priority }
}

const buffer = (v: bigint, bps: number) => (v * BigInt(bps)) / 10_000n

/** Fill nonce, initCode / 7702 auth, fees, paymaster data and gas limits. Returns an unsigned (stub-signed) user operation. */
export async function prepareUserOperation(p: PrepareUserOperationParams): Promise<UserOperation> {
  const { account, bundler } = p
  if (bundler.entryPoint.toLowerCase() !== account.entryPoint.address.toLowerCase())
    throw new QoraError(`Bundler entry point ${bundler.entryPoint} ≠ account entry point ${account.entryPoint.address}`)
  const chainId = p.chainId ?? hexToNumber(await account.client.request<Hex>({ method: 'eth_chainId', params: [] }))
  const [nonce, deployed, fees] = await Promise.all([
    account.getNonce(p.nonceKey),
    account.isDeployed(),
    typeof p.gasPrice === 'function' ? p.gasPrice() : p.gasPrice ? Promise.resolve(p.gasPrice) : estimateFees(account),
  ])
  const op: UserOperation = {
    sender: account.address,
    nonce,
    callData: account.encodeCalls(p.calls),
    callGasLimit: 0n,
    verificationGasLimit: 0n,
    preVerificationGas: 0n,
    ...fees,
    signature: account.getStubSignature(),
  }
  if (!deployed) Object.assign(op, await account.getFactoryArgs())
  if (account.delegate && !deployed) {
    if (p.authorization) op.authorization = p.authorization
    else {
      if (!account.owner.signAuthorization)
        throw new QoraError('EIP-7702 account is not delegated yet and the owner cannot sign authorizations; pass `authorization`')
      const txNonce = await account.client.request<Hex>({ method: 'eth_getTransactionCount', params: [account.address, 'pending'] })
      op.authorization = await account.owner.signAuthorization({ chainId, address: account.delegate, nonce: hexToBigInt(txNonce) })
    }
  } else if (account.delegate) {
    delete op.factory
    delete op.factoryData
  }
  let isFinal = false
  if (p.paymaster) {
    const stub = await p.paymaster.getPaymasterStubData(op, account.entryPoint.address, chainId, p.paymasterContext)
    applyPaymaster(op, stub)
    isFinal = !!stub.isFinal
  }
  const est = await bundler.estimateUserOperationGas(op)
  const bps = p.gasBufferBps ?? 11_000
  op.callGasLimit = buffer(est.callGasLimit, bps)
  op.verificationGasLimit = buffer(est.verificationGasLimit, bps)
  op.preVerificationGas = buffer(est.preVerificationGas, bps)
  if (est.paymasterVerificationGasLimit !== undefined) op.paymasterVerificationGasLimit = buffer(est.paymasterVerificationGasLimit, bps)
  if (est.paymasterPostOpGasLimit !== undefined) op.paymasterPostOpGasLimit = buffer(est.paymasterPostOpGasLimit, bps)
  if (p.paymaster && !isFinal) applyPaymaster(op, await p.paymaster.getPaymasterData(op, account.entryPoint.address, chainId, p.paymasterContext))
  return op
}

function applyPaymaster(op: UserOperation, r: Awaited<ReturnType<PaymasterClient['getPaymasterData']>>) {
  if (r.paymasterAndData) op.paymasterAndData = r.paymasterAndData
  if (r.paymaster) op.paymaster = r.paymaster
  if (r.paymasterData) op.paymasterData = r.paymasterData
  if (r.paymasterVerificationGasLimit !== undefined) op.paymasterVerificationGasLimit = r.paymasterVerificationGasLimit
  if (r.paymasterPostOpGasLimit !== undefined) op.paymasterPostOpGasLimit = r.paymasterPostOpGasLimit
}

/** prepare → sign → eth_sendUserOperation. Returns the userOpHash. */
export async function sendUserOperation(
  p: PrepareUserOperationParams,
): Promise<{ hash: Hex; userOperation: UserOperation; wait: (o?: { timeout?: number; pollingInterval?: number }) => Promise<UserOperationReceipt> }> {
  const chainId = p.chainId ?? hexToNumber(await p.account.client.request<Hex>({ method: 'eth_chainId', params: [] }))
  const op = await prepareUserOperation({ ...p, chainId })
  op.signature = await p.account.signUserOperation(op, chainId)
  const hash = await p.bundler.sendUserOperation(op)
  return { hash, userOperation: op, wait: (o) => p.bundler.waitForUserOperationReceipt(hash, o) }
}
