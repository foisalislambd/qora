import {
  type Address,
  type Hex,
  type Transport,
  type TypedData,
  type LocalAccount,
  type SignedAuthorization,
  encodeFunctionData,
  decodeFunctionResult,
  parseAbi,
  getDelegation,
  QoraError,
} from '@qora/utils'
import { type EntryPointVersion, type UserOperation, ENTRY_POINTS, getUserOperationHash, getUserOperationTypedData } from './userop.js'

export interface Call {
  to: Address
  value?: bigint
  data?: Hex
}

/** Anything that can sign for the account: a LocalAccount or an EIP-1193 wallet (see `providerOwner`). */
export interface Owner {
  address: Address
  signMessage(p: { message: string | { raw: Hex | Uint8Array } }): Promise<Hex>
  signTypedData(td: TypedData): Promise<Hex>
  /** Raw-hash signing (local keys only). */
  signHash?(hash: Hex): Promise<Hex>
  signAuthorization?(a: { chainId: number; address: Address; nonce: number | bigint }): Promise<SignedAuthorization>
}

export interface SmartAccount {
  address: Address
  entryPoint: { address: Address; version: EntryPointVersion }
  /** Public RPC used for nonce / code reads. */
  client: Transport
  owner: Owner
  /** Present for EIP-7702 accounts: the implementation the EOA delegates to. */
  delegate?: Address
  getNonce(key?: bigint): Promise<bigint>
  isDeployed(): Promise<boolean>
  /** initCode parts for an undeployed account (v0.7+). */
  getFactoryArgs(): Promise<{ factory?: Address | '0x7702'; factoryData?: Hex }>
  encodeCalls(calls: Call[]): Hex
  /** Dummy signature with the right length for gas estimation. */
  getStubSignature(): Hex
  signUserOperation(op: UserOperation, chainId: number): Promise<Hex>
}

const DUMMY_ECDSA =
  '0xfffffffffffffffffffffffffffffff0000000000000000000000000000000007aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1c' as Hex

const entryPointAbi = parseAbi(['function getNonce(address sender, uint192 key) view returns (uint256)'])

async function ethCall(client: Transport, to: Address, data: Hex): Promise<Hex> {
  return client.request<Hex>({ method: 'eth_call', params: [{ to, data }, 'latest'] })
}

async function readNonce(client: Transport, entryPoint: Address, sender: Address, key = 0n): Promise<bigint> {
  const data = await ethCall(client, entryPoint, encodeFunctionData({ abi: entryPointAbi, functionName: 'getNonce', args: [sender, key] }))
  return decodeFunctionResult({ abi: entryPointAbi, functionName: 'getNonce', data }) as bigint
}

const getCode = (client: Transport, address: Address) => client.request<Hex>({ method: 'eth_getCode', params: [address, 'latest'] })

/* ------------------------------------------------------------------ */
/* eth-infinitism SimpleAccount (EntryPoint v0.7)                       */
/* ------------------------------------------------------------------ */

export const SIMPLE_ACCOUNT_FACTORY_V07 = '0x91E60e0613810449d098b0b5Ec8b51A0FE8c8985' as const
const simpleFactoryAbi = parseAbi([
  'function createAccount(address owner, uint256 salt) returns (address)',
  'function getAddress(address owner, uint256 salt) view returns (address)',
])
const simpleAccountAbi = parseAbi([
  'function execute(address dest, uint256 value, bytes func)',
  'function executeBatch(address[] dest, uint256[] value, bytes[] func)',
])

/** eth-infinitism `SimpleAccount` v0.7: single ECDSA owner, counterfactual CREATE2 address from the factory. */
export async function toSimpleSmartAccount(p: {
  client: Transport
  owner: Owner
  salt?: bigint
  factory?: Address
  address?: Address
  entryPoint?: Address
}): Promise<SmartAccount> {
  const factory = p.factory ?? SIMPLE_ACCOUNT_FACTORY_V07
  const salt = p.salt ?? 0n
  const entryPoint = p.entryPoint ?? ENTRY_POINTS['0.7']
  const factoryData = encodeFunctionData({ abi: simpleFactoryAbi, functionName: 'createAccount', args: [p.owner.address, salt] })
  const address =
    p.address ??
    (decodeFunctionResult({
      abi: simpleFactoryAbi,
      functionName: 'getAddress',
      data: await ethCall(p.client, factory, encodeFunctionData({ abi: simpleFactoryAbi, functionName: 'getAddress', args: [p.owner.address, salt] })),
    }) as Address)
  let deployed = false
  const account: SmartAccount = {
    address,
    client: p.client,
    owner: p.owner,
    entryPoint: { address: entryPoint, version: '0.7' },
    getNonce: (key) => readNonce(p.client, entryPoint, address, key),
    async isDeployed() {
      if (deployed) return true
      const code = await getCode(p.client, address)
      return (deployed = !!code && code !== '0x')
    },
    async getFactoryArgs() {
      return (await account.isDeployed()) ? {} : { factory, factoryData }
    },
    encodeCalls(calls) {
      if (calls.length === 1) {
        const c = calls[0]!
        return encodeFunctionData({ abi: simpleAccountAbi, functionName: 'execute', args: [c.to, c.value ?? 0n, c.data ?? '0x'] })
      }
      return encodeFunctionData({
        abi: simpleAccountAbi,
        functionName: 'executeBatch',
        args: [calls.map((c) => c.to), calls.map((c) => c.value ?? 0n), calls.map((c) => c.data ?? '0x')],
      })
    },
    getStubSignature: () => DUMMY_ECDSA,
    async signUserOperation(op, chainId) {
      const hash = getUserOperationHash({ userOperation: { ...op, sender: address }, entryPointAddress: entryPoint, entryPointVersion: '0.7', chainId })
      // SimpleAccount v0.7 validates toEthSignedMessageHash(userOpHash)
      return p.owner.signMessage({ message: { raw: hash } })
    },
  }
  return account
}

/* ------------------------------------------------------------------ */
/* EIP-7702: eth-infinitism Simple7702Account (EntryPoint v0.8 / v0.9)  */
/* ------------------------------------------------------------------ */

export const SIMPLE_7702_ACCOUNT_V08 = '0xe6Cae83BdE06E4c305530e199D7217f42808555B' as const
export const SIMPLE_7702_ACCOUNT_V09 = '0xa46cc63eBF4Bd77888AA327837d20b23A63a56B5' as const
const simple7702Abi = parseAbi([
  'function execute(address target, uint256 value, bytes data)',
  'function executeBatch((address target, uint256 value, bytes data)[] calls)',
])

/**
 * The owner's EOA *is* the smart account: it delegates its code to `Simple7702Account` via an EIP-7702 authorization
 * that is attached to the first user operation (`eip7702Auth`). Requires a raw-hash/typed-data capable owner.
 */
export async function toSimple7702SmartAccount(p: {
  client: Transport
  owner: Owner
  entryPointVersion?: '0.8' | '0.9'
  implementation?: Address
}): Promise<SmartAccount> {
  const version = p.entryPointVersion ?? '0.8'
  const entryPoint = ENTRY_POINTS[version]
  const delegate = p.implementation ?? (version === '0.9' ? SIMPLE_7702_ACCOUNT_V09 : SIMPLE_7702_ACCOUNT_V08)
  const address = p.owner.address
  const account: SmartAccount = {
    address,
    client: p.client,
    owner: p.owner,
    delegate,
    entryPoint: { address: entryPoint, version },
    getNonce: (key) => readNonce(p.client, entryPoint, address, key),
    async isDeployed() {
      return getDelegation(await getCode(p.client, address))?.toLowerCase() === delegate.toLowerCase()
    },
    async getFactoryArgs() {
      return { factory: '0x7702', factoryData: '0x' }
    },
    encodeCalls(calls) {
      if (calls.length === 1) {
        const c = calls[0]!
        return encodeFunctionData({ abi: simple7702Abi, functionName: 'execute', args: [c.to, c.value ?? 0n, c.data ?? '0x'] })
      }
      return encodeFunctionData({
        abi: simple7702Abi,
        functionName: 'executeBatch',
        args: [calls.map((c) => ({ target: c.to, value: c.value ?? 0n, data: c.data ?? '0x' }))],
      })
    },
    getStubSignature: () => DUMMY_ECDSA,
    async signUserOperation(op, chainId) {
      const hash = getUserOperationHash({ userOperation: { ...op, sender: address }, entryPointAddress: entryPoint, entryPointVersion: version, chainId })
      // Simple7702Account validates ECDSA.recover(userOpHash) == address(this); userOpHash is the EIP-712 digest.
      if (p.owner.signHash) return p.owner.signHash(hash)
      return p.owner.signTypedData(getUserOperationTypedData({ userOperation: { ...op, sender: address }, entryPointAddress: entryPoint, chainId }))
    },
  }
  return account
}

/* ------------------------------------------------------------------ */

/** Wrap an EIP-1193 wallet as an Owner (personal_sign / eth_signTypedData_v4). */
export function providerOwner(provider: { request(a: { method: string; params?: unknown }): Promise<unknown> }, address: Address): Owner {
  const json = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x))
  return {
    address,
    async signMessage({ message }) {
      const data = typeof message === 'string' ? numberToHexUtf8(message) : typeof message.raw === 'string' ? message.raw : bytesHex(message.raw)
      return (await provider.request({ method: 'personal_sign', params: [data, address] })) as Hex
    },
    async signTypedData(td) {
      const types = { EIP712Domain: domainTypes((td.domain ?? {}) as Record<string, unknown>), ...td.types }
      return (await provider.request({ method: 'eth_signTypedData_v4', params: [address, json({ ...td, types })] })) as Hex
    },
  }
}

function domainTypes(d: Record<string, unknown>) {
  return [
    ['name', 'string'],
    ['version', 'string'],
    ['chainId', 'uint256'],
    ['verifyingContract', 'address'],
    ['salt', 'bytes32'],
  ]
    .filter(([n]) => d[n!] !== undefined)
    .map(([name, type]) => ({ name: name!, type: type! }))
}
const bytesHex = (b: Uint8Array) => `0x${Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')}` as Hex
const numberToHexUtf8 = (s: string) => bytesHex(new TextEncoder().encode(s))

/** Use a LocalAccount as owner. */
export const localOwner = (a: LocalAccount): Owner => a

export class SmartAccountError extends QoraError {
  override name = 'SmartAccountError'
}
