import { encodeAbiParameters } from './abi.js'
import { keccak256, id } from './hash.js'
import { type Hex, concat, stringToHex, toHex } from './hex.js'

export interface TypedDataField {
  name: string
  type: string
}
export type TypedDataTypes = Record<string, readonly TypedDataField[]>
export interface TypedDataDomain {
  name?: string
  version?: string
  chainId?: number | bigint
  verifyingContract?: `0x${string}`
  salt?: Hex
}
export interface TypedData {
  domain?: TypedDataDomain
  types: TypedDataTypes
  primaryType: string
  message: Record<string, unknown>
}

const DOMAIN_FIELDS: TypedDataField[] = [
  { name: 'name', type: 'string' },
  { name: 'version', type: 'string' },
  { name: 'chainId', type: 'uint256' },
  { name: 'verifyingContract', type: 'address' },
  { name: 'salt', type: 'bytes32' },
]

export function getDomainTypes(domain: TypedDataDomain): TypedDataField[] {
  return DOMAIN_FIELDS.filter((f) => (domain as Record<string, unknown>)[f.name] !== undefined)
}

function deps(primary: string, types: TypedDataTypes, found = new Set<string>()): Set<string> {
  const base = primary.replace(/\[.*$/, '')
  if (found.has(base) || !types[base]) return found
  found.add(base)
  for (const f of types[base]!) deps(f.type, types, found)
  return found
}

export function encodeType(primaryType: string, types: TypedDataTypes): string {
  const [primary, ...rest] = [...deps(primaryType, types)]
  return [primary!, ...rest.sort()].map((t) => `${t}(${types[t]!.map((f) => `${f.type} ${f.name}`).join(',')})`).join('')
}

export const hashType = (primaryType: string, types: TypedDataTypes): Hex => id(encodeType(primaryType, types))

function encodeField(type: string, value: unknown, types: TypedDataTypes): [string, unknown] {
  if (types[type]) return ['bytes32', hashStruct(type, value as Record<string, unknown>, types)]
  if (type === 'string') return ['bytes32', keccak256(stringToHex(value as string))]
  if (type === 'bytes') return ['bytes32', keccak256(toHex(value as Hex))]
  const arr = /^(.*)\[(\d*)\]$/.exec(type)
  if (arr) {
    const items = (value as unknown[]).map((v) => encodeField(arr[1]!, v, types))
    return [
      'bytes32',
      keccak256(
        encodeAbiParameters(
          items.map(([t]) => ({ type: t })),
          items.map(([, v]) => v),
        ),
      ),
    ]
  }
  return [type, value]
}

export function encodeData(primaryType: string, data: Record<string, unknown>, types: TypedDataTypes): Hex {
  const fields = types[primaryType]!
  const enc = fields.map((f) => encodeField(f.type, data[f.name], types))
  return encodeAbiParameters([{ type: 'bytes32' }, ...enc.map(([t]) => ({ type: t }))], [hashType(primaryType, types), ...enc.map(([, v]) => v)])
}

export const hashStruct = (primaryType: string, data: Record<string, unknown>, types: TypedDataTypes): Hex => keccak256(encodeData(primaryType, data, types))

export function hashDomain(domain: TypedDataDomain): Hex {
  return hashStruct('EIP712Domain', domain as Record<string, unknown>, { EIP712Domain: getDomainTypes(domain) })
}

/** EIP-712 signing hash: keccak256("\x19\x01" ‖ domainSeparator ‖ hashStruct(message)). */
export function hashTypedData({ domain = {}, types, primaryType, message }: TypedData): Hex {
  const t: TypedDataTypes = { EIP712Domain: getDomainTypes(domain), ...types }
  const parts: Hex[] = ['0x1901', hashStruct('EIP712Domain', domain as Record<string, unknown>, t)]
  if (primaryType !== 'EIP712Domain') parts.push(hashStruct(primaryType, message, t))
  return keccak256(concat(parts))
}

/** JSON-serialise typed data for eth_signTypedData_v4 (bigints → strings). */
export function serializeTypedData(td: TypedData): string {
  const t: TypedDataTypes = { EIP712Domain: getDomainTypes(td.domain ?? {}), ...td.types }
  return JSON.stringify({ ...td, types: t }, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
}
