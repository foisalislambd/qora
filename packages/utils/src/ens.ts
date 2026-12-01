import { keccak256 } from './hash.js'
import { type Hex, bytesToHex, concatBytes, utf8ToBytes } from './hex.js'

/** Fast approximate normalisation (NFC + lower-case) used by `namehash`. For user input use the full ENSIP-15 `ensNormalize` from `@qora/utils/ensip15`. */
export const normalize = (name: string): string => name.normalize('NFC').toLowerCase().trim()

export const labelhash = (label: string): Hex => keccak256(utf8ToBytes(label))

/** ENS namehash (EIP-137). */
export function namehash(name: string): Hex {
  let node = new Uint8Array(32)
  if (!name) return bytesToHex(node)
  const labels = normalize(name).split('.')
  for (let i = labels.length - 1; i >= 0; i--) {
    node = keccak256(concatBytes(node, keccak256(utf8ToBytes(labels[i]!), 'bytes')), 'bytes') as Uint8Array<ArrayBuffer>
  }
  return bytesToHex(node)
}

/** DNS wire-format encoding used by the ENS Universal Resolver. */
export function packetToBytes(name: string): Hex {
  const parts = normalize(name).split('.').filter(Boolean)
  const chunks = parts.map((l) => {
    const b = utf8ToBytes(l)
    return concatBytes(new Uint8Array([b.length]), b)
  })
  return bytesToHex(concatBytes(...chunks, new Uint8Array([0])))
}
