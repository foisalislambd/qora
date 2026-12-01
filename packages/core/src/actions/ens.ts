import {
  type Abi,
  type Address,
  type Hex,
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  isAddressEqual,
  namehash,
  packetToBytes,
  zeroAddress,
} from '@qora/utils'
import { LOCAL_BATCH_GATEWAY } from '../ccip.js'
import type { Config } from '../config.js'
import { ContractFunctionRevertedError, readContract } from './read.js'

/**
 * ENS via the Universal Resolver (ENSv2-ready): wildcard / ENSIP-10 names, CCIP-Read (EIP-3668)
 * off-chain names (e.g. `*.cb.id`, `*.uni.eth`), multichain reverse resolution (ENSIP-19).
 * Names should be ENSIP-15 normalised first: `import { ensNormalize } from '@qora/utils/ensip15'`.
 * Chains without `ensUniversalResolver` fall back to direct registry → resolver reads.
 */

const RESOLVER_ABI: Abi = [
  { type: 'function', name: 'addr', stateMutability: 'view', inputs: [{ type: 'bytes32' }], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'addr', stateMutability: 'view', inputs: [{ type: 'bytes32' }, { type: 'uint256' }], outputs: [{ type: 'bytes' }] },
  { type: 'function', name: 'name', stateMutability: 'view', inputs: [{ type: 'bytes32' }], outputs: [{ type: 'string' }] },
  { type: 'function', name: 'text', stateMutability: 'view', inputs: [{ type: 'bytes32' }, { type: 'string' }], outputs: [{ type: 'string' }] },
  { type: 'function', name: 'contenthash', stateMutability: 'view', inputs: [{ type: 'bytes32' }], outputs: [{ type: 'bytes' }] },
]
const UR_ERRORS: Abi = [
  { type: 'error', name: 'ResolverNotFound', inputs: [{ type: 'bytes' }] },
  { type: 'error', name: 'ResolverNotContract', inputs: [{ type: 'bytes' }, { type: 'address' }] },
  { type: 'error', name: 'ResolverError', inputs: [{ type: 'bytes' }] },
  { type: 'error', name: 'UnsupportedResolverProfile', inputs: [{ type: 'bytes4' }] },
  { type: 'error', name: 'ReverseAddressMismatch', inputs: [{ type: 'string' }, { type: 'bytes' }] },
  { type: 'error', name: 'HttpError', inputs: [{ type: 'uint16' }, { type: 'string' }] },
  { type: 'error', name: 'EmptyAddress', inputs: [] },
]
const UR_ABI: Abi = [
  ...UR_ERRORS,
  {
    type: 'function',
    name: 'resolveWithGateways',
    stateMutability: 'view',
    inputs: [{ type: 'bytes' }, { type: 'bytes' }, { type: 'string[]' }],
    outputs: [{ type: 'bytes' }, { type: 'address' }],
  },
  {
    type: 'function',
    name: 'reverseWithGateways',
    stateMutability: 'view',
    inputs: [{ type: 'bytes' }, { type: 'uint256' }, { type: 'string[]' }],
    outputs: [{ type: 'string' }, { type: 'address' }, { type: 'address' }],
  },
]
const REGISTRY_ABI: Abi = [{ type: 'function', name: 'resolver', stateMutability: 'view', inputs: [{ type: 'bytes32' }], outputs: [{ type: 'address' }] }]

export interface EnsOptions {
  chainId?: number
  /** CCIP-Read gateways passed to the Universal Resolver (default: local batch gateway). */
  gatewayUrls?: string[]
  /** Throw on resolver errors instead of returning null. */
  strict?: boolean
}

/** ENSIP-11 coin type for an EVM chain id (mainnet = 60). */
export function toCoinType(chainId: number): bigint {
  if (chainId === 1) return 60n
  if (chainId < 0 || chainId >= 0x80000000) throw new Error(`Invalid chain id ${chainId}`)
  return BigInt((0x80000000 | chainId) >>> 0)
}

function ensChain(config: Config, chainId?: number) {
  const id = chainId ?? (config.chains.some((c) => c.id === 1) ? 1 : config.getState().chainId)
  const chain = config.chains.find((c) => c.id === id)
  const ur = chain?.contracts?.ensUniversalResolver?.address
  const registry = chain?.contracts?.ensRegistry?.address
  if (!ur && !registry) throw new Error(`ENS is not configured for chain ${id}`)
  return { id, ur, registry }
}

function isNullUrError(e: unknown): boolean {
  if (!(e instanceof ContractFunctionRevertedError))
    return /CCIP-Read|OffchainLookup|ResolverNotFound|ResolverError|ResolverNotContract|UnsupportedResolverProfile|ReverseAddressMismatch/.test(
      String((e as Error)?.message),
    )
  return (
    !e.reason || /ResolverNotFound|ResolverNotContract|ResolverError|UnsupportedResolverProfile|ReverseAddressMismatch|HttpError|EmptyAddress/.test(e.reason)
  )
}

/** Generic resolver call through the Universal Resolver; returns decoded result or null. */
async function urResolve(config: Config, name: string, fn: string, args: readonly unknown[], o: EnsOptions): Promise<unknown> {
  const { id, ur, registry } = ensChain(config, o.chainId)
  const node = namehash(name)
  const data = encodeFunctionData({ abi: RESOLVER_ABI, functionName: fn, args: [node, ...args] })
  try {
    if (ur) {
      const [res] = (await readContract(config, {
        address: ur,
        abi: UR_ABI,
        functionName: 'resolveWithGateways',
        args: [packetToBytes(name), data, o.gatewayUrls ?? [LOCAL_BATCH_GATEWAY]],
        chainId: id,
      })) as [Hex, Address]
      if (res === '0x') return null
      return decodeFunctionResult({ abi: RESOLVER_ABI, functionName: fn, data: res, args: [node, ...args] })
    }
    const resolver = (await readContract(config, { address: registry!, abi: REGISTRY_ABI, functionName: 'resolver', args: [node], chainId: id })) as Address
    if (resolver === zeroAddress) return null
    return await readContract(config, { address: resolver, abi: RESOLVER_ABI, functionName: fn, args: [node, ...args], chainId: id })
  } catch (e) {
    if (!o.strict && isNullUrError(e)) return null
    throw e
  }
}

/** Forward resolution: name → address (optionally for another chain via ENSIP-11 `coinType`). */
export async function getEnsAddress(config: Config, p: { name: string; coinType?: bigint } & EnsOptions): Promise<Address | null> {
  if (p.coinType !== undefined && p.coinType !== 60n) {
    const raw = (await urResolve(config, p.name, 'addr', [p.coinType], p)) as Hex | null
    if (!raw || raw === '0x') return null
    return raw.length === 42 ? getAddress(raw) : null
  }
  const a = (await urResolve(config, p.name, 'addr', [], p)) as Address | null
  return a && a !== zeroAddress ? a : null
}

/** Reverse resolution: address → primary name (forward-verified by the Universal Resolver). */
export async function getEnsName(config: Config, p: { address: Address; coinType?: bigint } & EnsOptions): Promise<string | null> {
  const { id, ur } = ensChain(config, p.chainId)
  try {
    if (ur) {
      const [name] = (await readContract(config, {
        address: ur,
        abi: UR_ABI,
        functionName: 'reverseWithGateways',
        args: [p.address, p.coinType ?? 60n, p.gatewayUrls ?? [LOCAL_BATCH_GATEWAY]],
        chainId: id,
      })) as [string, Address, Address]
      return name || null
    }
    const name = (await urResolve(config, `${p.address.slice(2).toLowerCase()}.addr.reverse`, 'name', [], p)) as string | null
    if (!name) return null
    const fwd = await getEnsAddress(config, { ...p, name })
    return fwd && isAddressEqual(fwd, p.address) ? name : null
  } catch (e) {
    if (p.strict) throw e
    return null
  }
}

export async function getEnsText(config: Config, p: { name: string; key: string } & EnsOptions): Promise<string | null> {
  const v = (await urResolve(config, p.name, 'text', [p.key], p)) as string | null
  return v || null
}

export async function getEnsResolver(config: Config, p: { name: string; chainId?: number }): Promise<Address | null> {
  const { id, registry } = ensChain(config, p.chainId)
  if (!registry) return null
  const r = (await readContract(config, { address: registry, abi: REGISTRY_ABI, functionName: 'resolver', args: [namehash(p.name)], chainId: id })) as Address
  return r === zeroAddress ? null : r
}

/** Avatar URL for an ENS name. https/ipfs/ar/data URIs supported; NFT (eip155:) avatars go via the ENS metadata service. */
export async function getEnsAvatar(config: Config, p: { name: string; ipfsGateway?: string } & EnsOptions): Promise<string | null> {
  const record = await getEnsText(config, { ...p, key: 'avatar' }).catch(() => null)
  if (!record) return null
  const gw = p.ipfsGateway ?? 'https://ipfs.io'
  if (/^https?:|^data:image\//.test(record)) return record
  if (record.startsWith('ipfs://')) return `${gw}/ipfs/${record.slice(7).replace(/^ipfs\//, '')}`
  if (record.startsWith('ar://')) return `https://arweave.net/${record.slice(5)}`
  if (record.startsWith('eip155:')) return `https://metadata.ens.domains/mainnet/avatar/${encodeURIComponent(p.name)}`
  return null
}
