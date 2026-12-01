/** Parse a decimal string into its integer representation with `decimals`. */
export function parseUnits(value: string, decimals: number): bigint {
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(value.trim())) throw new Error(`Invalid number: ${value}`)
  let v = value.trim()
  const neg = v.startsWith('-')
  if (neg) v = v.slice(1)
  const [int = '0', frac = ''] = v.split('.')
  if (frac.length > decimals) {
    // round half up on the dropped digits
    const keep = frac.slice(0, decimals)
    const roundUp = Number(frac[decimals]) >= 5
    let n = BigInt((int || '0') + keep.padEnd(decimals, '0'))
    if (roundUp) n += 1n
    return neg ? -n : n
  }
  const n = BigInt((int || '0') + frac.padEnd(decimals, '0'))
  return neg ? -n : n
}

/** Format an integer amount as a decimal string with `decimals`. */
export function formatUnits(value: bigint, decimals: number): string {
  const neg = value < 0n
  const s = (neg ? -value : value).toString().padStart(decimals + 1, '0')
  const int = s.slice(0, s.length - decimals)
  const frac = s.slice(s.length - decimals).replace(/0+$/, '')
  return `${neg ? '-' : ''}${int}${frac ? '.' + frac : ''}`
}

export const parseEther = (v: string): bigint => parseUnits(v, 18)
export const formatEther = (v: bigint): string => formatUnits(v, 18)
export const parseGwei = (v: string): bigint => parseUnits(v, 9)
export const formatGwei = (v: bigint): string => formatUnits(v, 9)
