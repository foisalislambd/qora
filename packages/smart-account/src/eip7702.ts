import {
  type Address,
  type Hex,
  type Transport,
  type SignedAuthorization,
  type LocalAccount,
  keccak256,
  concat,
  toRlp,
  intToRlpBytes,
  toRlpAuthorizationList,
  hexToBigInt,
  getDelegation,
  hexToBytes,
} from '@qora/utils'

/** Read the current EIP-7702 delegate of an EOA (null = plain EOA). */
export async function getDelegate(client: Transport, address: Address): Promise<Address | null> {
  return getDelegation(await client.request<Hex>({ method: 'eth_getCode', params: [address, 'latest'] }))
}

/**
 * Fill an authorization's nonce/chainId from the chain. If the authority also sends the
 * transaction (`executor: 'self'`) the nonce is account nonce + 1 (the tx consumes one first).
 */
export async function prepareAuthorization(p: {
  client: Transport
  authority: Address
  contractAddress: Address
  chainId?: number
  nonce?: bigint
  executor?: 'self'
}) {
  const [chainIdHex, nonceHex] = await Promise.all([
    p.chainId !== undefined ? null : p.client.request<Hex>({ method: 'eth_chainId', params: [] }),
    p.nonce !== undefined ? null : p.client.request<Hex>({ method: 'eth_getTransactionCount', params: [p.authority, 'pending'] }),
  ])
  const nonce = p.nonce ?? hexToBigInt(nonceHex!) + (p.executor === 'self' ? 1n : 0n)
  return { chainId: p.chainId ?? Number(chainIdHex), address: p.contractAddress, nonce }
}

export interface TransactionEip7702 {
  chainId: number
  nonce: bigint | number
  maxPriorityFeePerGas: bigint
  maxFeePerGas: bigint
  gas: bigint
  to: Address
  value?: bigint
  data?: Hex
  accessList?: { address: Address; storageKeys: Hex[] }[]
  authorizationList: SignedAuthorization[]
}

const n = intToRlpBytes

function fields(tx: TransactionEip7702) {
  return [
    n(tx.chainId),
    n(tx.nonce),
    n(tx.maxPriorityFeePerGas),
    n(tx.maxFeePerGas),
    n(tx.gas),
    tx.to,
    n(tx.value ?? 0n),
    tx.data ?? '0x',
    (tx.accessList ?? []).map((a) => [a.address, a.storageKeys]),
    toRlpAuthorizationList(tx.authorizationList),
  ]
}

/** Serialise a type-4 (set-code) transaction: `0x04 ‖ rlp([...fields, yParity, r, s])`. */
export function serializeTransactionEip7702(tx: TransactionEip7702, sig?: { r: Hex; s: Hex; yParity: 0 | 1 }): Hex {
  const f: unknown[] = fields(tx)
  if (sig) f.push(n(sig.yParity), n(hexToBigInt(sig.r)), n(hexToBigInt(sig.s)))
  return concat(['0x04', toRlp(f as never)])
}

/** Signing hash of a type-4 transaction. */
export const hashTransactionEip7702 = (tx: TransactionEip7702): Hex => keccak256(serializeTransactionEip7702(tx))

/** Sign a type-4 transaction with a local key (e.g. a relayer/sponsor that submits other EOAs' authorizations). */
export async function signTransactionEip7702(account: LocalAccount, tx: TransactionEip7702): Promise<Hex> {
  const sig = hexToBytes(await account.signHash(hashTransactionEip7702(tx)))
  const hex = (b: Uint8Array) => `0x${Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')}` as Hex
  return serializeTransactionEip7702(tx, { r: hex(sig.subarray(0, 32)), s: hex(sig.subarray(32, 64)), yParity: (sig[64]! - 27) as 0 | 1 })
}
