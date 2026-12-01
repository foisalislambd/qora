import { type Abi, type Address, isAddressEqual, namehash, zeroAddress } from '@qora/utils'
import type { Config } from '../config.js'
import { readContract } from './read.js'

const REGISTRY_ABI: Abi = [{ type: 'function', name: 'resolver', stateMutability: 'view', inputs: [{ type: 'bytes32' }], outputs: [{ type: 'address' }] }]
const RESOLVER_ABI: Abi = [
  { type: 'function', name: 'addr', stateMutability: 'view', inputs: [{ type: 'bytes32' }], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'name', stateMutability: 'view', inputs: [{ type: 'bytes32' }], outputs: [{ type: 'string' }] },
  { type: 'function', name: 'text', stateMutability: 'view', inputs: [{ type: 'bytes32' }, { type: 'string' }], outputs: [{ type: 'string' }] },
]

function ensChain(config: Config, chainId?: number) {
  const id = chainId ?? (config.chains.some((c) => c.id === 1) ? 1 : config.getState().chainId)
  const registry = config.chains.find((c) => c.id === id)?.contracts?.ensRegistry?.address
  if (!registry) throw new Error(`ENS registry not configured for chain ${id}`)
  return { id, registry }
}

async function resolverOf(config: Config, node: `0x${string}`, chainId?: number): Promise<Address | null> {
  const { id, registry } = ensChain(config, chainId)
  const r = (await readContract(config, { address: registry, abi: REGISTRY_ABI, functionName: 'resolver', args: [node], chainId: id })) as Address
  return r === zeroAddress ? null : r
}

/** Forward resolution: name → address. (ENSIP-10 wildcard/CCIP-read names are not resolved.) */
export async function getEnsAddress(config: Config, p: { name: string; chainId?: number }): Promise<Address | null> {
  const node = namehash(p.name)
  const resolver = await resolverOf(config, node, p.chainId)
  if (!resolver) return null
  const a = (await readContract(config, { address: resolver, abi: RESOLVER_ABI, functionName: 'addr', args: [node], chainId: ensChain(config, p.chainId).id })) as Address
  return a === zeroAddress ? null : a
}

/** Reverse resolution: address → primary name (forward-verified). */
export async function getEnsName(config: Config, p: { address: Address; chainId?: number }): Promise<string | null> {
  try {
    const node = namehash(`${p.address.slice(2).toLowerCase()}.addr.reverse`)
    const resolver = await resolverOf(config, node, p.chainId)
    if (!resolver) return null
    const name = (await readContract(config, { address: resolver, abi: RESOLVER_ABI, functionName: 'name', args: [node], chainId: ensChain(config, p.chainId).id })) as string
    if (!name) return null
    const fwd = await getEnsAddress(config, { name, chainId: p.chainId })
    return fwd && isAddressEqual(fwd, p.address) ? name : null
  } catch {
    return null
  }
}

export async function getEnsText(config: Config, p: { name: string; key: string; chainId?: number }): Promise<string | null> {
  const node = namehash(p.name)
  const resolver = await resolverOf(config, node, p.chainId)
  if (!resolver) return null
  const v = (await readContract(config, { address: resolver, abi: RESOLVER_ABI, functionName: 'text', args: [node, p.key], chainId: ensChain(config, p.chainId).id })) as string
  return v || null
}

/** Avatar URL for an ENS name. https/ipfs/data URIs supported; NFT (eip155:) avatars go via the metadata service. */
export async function getEnsAvatar(config: Config, p: { name: string; chainId?: number; ipfsGateway?: string }): Promise<string | null> {
  const record = await getEnsText(config, { ...p, key: 'avatar' }).catch(() => null)
  if (!record) return null
  const gw = p.ipfsGateway ?? 'https://ipfs.io'
  if (/^https?:|^data:/.test(record)) return record
  if (record.startsWith('ipfs://')) return `${gw}/ipfs/${record.slice(7).replace(/^ipfs\//, '')}`
  if (record.startsWith('eip155:')) return `https://metadata.ens.domains/mainnet/avatar/${encodeURIComponent(p.name)}`
  return null
}
