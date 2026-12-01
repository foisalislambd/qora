import {
  type Address,
  getAddress,
  encodeAbiParameters,
  keccak256,
  hashTypedData,
  concat,
  padHex,
  numberToHex,
  type Hex,
  slice,
  size,
  type SignedAuthorization,
} from '@qora/utils'

export type EntryPointVersion = '0.6' | '0.7' | '0.8' | '0.9'

export const entryPoint06Address = '0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789' as const
export const entryPoint07Address = '0x0000000071727De22E5E9d8BAf0edAc6f37da032' as const
export const entryPoint08Address = '0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108' as const
export const entryPoint09Address = '0x433709009B8330FDa32311DF1C2AFA402eD8D009' as const
export const ENTRY_POINTS: Record<EntryPointVersion, Address> = {
  '0.6': entryPoint06Address,
  '0.7': entryPoint07Address,
  '0.8': entryPoint08Address,
  '0.9': entryPoint09Address,
}
/** `factory` marker meaning "this sender is an EIP-7702 delegated EOA" (EntryPoint ≥ v0.8). */
export const EIP7702_FACTORY_MARKER = '0x7702000000000000000000000000000000000000' as const

/** Unpacked user operation (bundler JSON-RPC shape, with bigints). v0.6 uses `initCode`/`paymasterAndData`; v0.7+ uses factory/paymaster fields. */
export interface UserOperation {
  sender: Address
  nonce: bigint
  callData: Hex
  callGasLimit: bigint
  verificationGasLimit: bigint
  preVerificationGas: bigint
  maxFeePerGas: bigint
  maxPriorityFeePerGas: bigint
  signature: Hex
  // v0.6
  initCode?: Hex
  paymasterAndData?: Hex
  // v0.7+
  factory?: Address | '0x7702'
  factoryData?: Hex
  paymaster?: Address
  paymasterVerificationGasLimit?: bigint
  paymasterPostOpGasLimit?: bigint
  paymasterData?: Hex
  /** v0.8+: EIP-7702 authorization for a delegated EOA sender. */
  authorization?: SignedAuthorization
}

export interface PackedUserOperation {
  sender: Address
  nonce: bigint
  initCode: Hex
  callData: Hex
  accountGasLimits: Hex
  preVerificationGas: bigint
  gasFees: Hex
  paymasterAndData: Hex
  signature: Hex
}

const u128 = (v: bigint | undefined) => padHex(numberToHex(v ?? 0n), { size: 16 })
const is7702 = (f?: string) => !!f && (f === '0x7702' || f.toLowerCase() === EIP7702_FACTORY_MARKER)

export function getInitCode(op: Pick<UserOperation, 'factory' | 'factoryData' | 'authorization' | 'initCode'>, opts: { forHash?: boolean } = {}): Hex {
  if (op.initCode !== undefined && op.factory === undefined) return op.initCode
  if (is7702(op.factory)) {
    if (!opts.forHash) return concat([EIP7702_FACTORY_MARKER, op.factoryData ?? '0x'])
    if (!op.authorization) return EIP7702_FACTORY_MARKER
    return concat([op.authorization.address, op.factoryData ?? '0x'])
  }
  if (!op.factory) return '0x'
  return concat([op.factory as Hex, op.factoryData ?? '0x'])
}

export function getPaymasterAndData(op: UserOperation): Hex {
  if (op.paymasterAndData !== undefined && op.paymaster === undefined) return op.paymasterAndData
  if (!op.paymaster) return '0x'
  return concat([op.paymaster, u128(op.paymasterVerificationGasLimit), u128(op.paymasterPostOpGasLimit), op.paymasterData ?? '0x'])
}

/** v0.7+ on-chain packed form. */
export function toPackedUserOperation(op: UserOperation, opts: { forHash?: boolean } = {}): PackedUserOperation {
  return {
    sender: op.sender,
    nonce: op.nonce,
    initCode: getInitCode(op, opts),
    callData: op.callData,
    accountGasLimits: concat([u128(op.verificationGasLimit), u128(op.callGasLimit)]),
    preVerificationGas: op.preVerificationGas,
    gasFees: concat([u128(op.maxPriorityFeePerGas), u128(op.maxFeePerGas)]),
    paymasterAndData: getPaymasterAndData(op),
    signature: op.signature,
  }
}

/** Reverse of toPackedUserOperation (e.g. for decoding handleOps calldata). */
export function fromPackedUserOperation(p: PackedUserOperation): UserOperation {
  const op: UserOperation = {
    sender: p.sender,
    nonce: p.nonce,
    callData: p.callData,
    signature: p.signature,
    preVerificationGas: p.preVerificationGas,
    verificationGasLimit: BigInt(slice(p.accountGasLimits, 0, 16)),
    callGasLimit: BigInt(slice(p.accountGasLimits, 16, 32)),
    maxPriorityFeePerGas: BigInt(slice(p.gasFees, 0, 16)),
    maxFeePerGas: BigInt(slice(p.gasFees, 16, 32)),
  }
  if (size(p.initCode) >= 20) {
    op.factory = getAddress(slice(p.initCode, 0, 20))
    op.factoryData = size(p.initCode) > 20 ? slice(p.initCode, 20) : '0x'
  }
  if (size(p.paymasterAndData) >= 52) {
    op.paymaster = getAddress(slice(p.paymasterAndData, 0, 20))
    op.paymasterVerificationGasLimit = BigInt(slice(p.paymasterAndData, 20, 36))
    op.paymasterPostOpGasLimit = BigInt(slice(p.paymasterAndData, 36, 52))
    op.paymasterData = size(p.paymasterAndData) > 52 ? slice(p.paymasterAndData, 52) : '0x'
  }
  return op
}

const PACKED_TYPES = {
  PackedUserOperation: [
    { type: 'address', name: 'sender' },
    { type: 'uint256', name: 'nonce' },
    { type: 'bytes', name: 'initCode' },
    { type: 'bytes', name: 'callData' },
    { type: 'bytes32', name: 'accountGasLimits' },
    { type: 'uint256', name: 'preVerificationGas' },
    { type: 'bytes32', name: 'gasFees' },
    { type: 'bytes', name: 'paymasterAndData' },
  ],
}

/** EIP-712 typed data a v0.8/v0.9 account signs (also usable with eth_signTypedData_v4). */
export function getUserOperationTypedData(p: { userOperation: UserOperation; entryPointAddress: Address; chainId: number }) {
  const { signature: _s, ...message } = toPackedUserOperation(p.userOperation, { forHash: true })
  return {
    domain: { name: 'ERC4337', version: '1', chainId: p.chainId, verifyingContract: p.entryPointAddress },
    types: PACKED_TYPES,
    primaryType: 'PackedUserOperation' as const,
    message: message as unknown as Record<string, unknown>,
  }
}

/** userOpHash as computed by `EntryPoint.getUserOpHash` for each version. */
export function getUserOperationHash(p: {
  userOperation: UserOperation
  entryPointAddress?: Address
  entryPointVersion: EntryPointVersion
  chainId: number
}): Hex {
  const ep = p.entryPointAddress ?? ENTRY_POINTS[p.entryPointVersion]
  const op = p.userOperation
  if (p.entryPointVersion === '0.8' || p.entryPointVersion === '0.9')
    return hashTypedData(getUserOperationTypedData({ userOperation: op, entryPointAddress: ep, chainId: p.chainId }))
  let inner: Hex
  if (p.entryPointVersion === '0.6') {
    const initCode = getInitCode(op, { forHash: true })
    inner = encodeAbiParameters(
      ['address', 'uint256', 'bytes32', 'bytes32', 'uint256', 'uint256', 'uint256', 'uint256', 'uint256', 'bytes32'].map((type) => ({ type })),
      [
        op.sender,
        op.nonce,
        keccak256(initCode),
        keccak256(op.callData),
        op.callGasLimit,
        op.verificationGasLimit,
        op.preVerificationGas,
        op.maxFeePerGas,
        op.maxPriorityFeePerGas,
        keccak256(op.paymasterAndData ?? '0x'),
      ],
    )
  } else {
    const pk = toPackedUserOperation(op, { forHash: true })
    inner = encodeAbiParameters(
      ['address', 'uint256', 'bytes32', 'bytes32', 'bytes32', 'uint256', 'bytes32', 'bytes32'].map((type) => ({ type })),
      [
        pk.sender,
        pk.nonce,
        keccak256(pk.initCode),
        keccak256(pk.callData),
        pk.accountGasLimits,
        pk.preVerificationGas,
        pk.gasFees,
        keccak256(pk.paymasterAndData),
      ],
    )
  }
  return keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'address' }, { type: 'uint256' }], [keccak256(inner), ep, BigInt(p.chainId)]))
}

const BIG_FIELDS = [
  'nonce',
  'callGasLimit',
  'verificationGasLimit',
  'preVerificationGas',
  'maxFeePerGas',
  'maxPriorityFeePerGas',
  'paymasterVerificationGasLimit',
  'paymasterPostOpGasLimit',
] as const

/** Serialise for bundler JSON-RPC (hex quantities, `eip7702Auth`). */
export function formatUserOperationRequest(op: Partial<UserOperation>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(op)) {
    if (v === undefined) continue
    if (k === 'authorization') {
      const a = v as SignedAuthorization
      out.eip7702Auth = {
        chainId: numberToHex(a.chainId),
        address: a.address,
        nonce: numberToHex(BigInt(a.nonce)),
        r: a.r,
        s: a.s,
        yParity: numberToHex(a.yParity),
      }
    } else if (k === 'factory' && v === '0x7702') out.factory = EIP7702_FACTORY_MARKER
    else out[k] = typeof v === 'bigint' ? numberToHex(v) : v
  }
  return out
}

/** Parse a bundler JSON user operation into bigints. */
export function parseUserOperation(raw: Record<string, unknown>): UserOperation {
  const op = { ...raw } as Record<string, unknown>
  for (const k of BIG_FIELDS) if (typeof op[k] === 'string') op[k] = BigInt(op[k] as string)
  return op as unknown as UserOperation
}
