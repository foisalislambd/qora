const A = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
export function toBase58(b: Uint8Array): string {
  let n = 0n
  for (const x of b) n = (n << 8n) + BigInt(x)
  let s = ''
  while (n > 0n) {
    s = A[Number(n % 58n)] + s
    n /= 58n
  }
  for (const x of b) {
    if (x) break
    s = '1' + s
  }
  return s
}
export function fromBase58(s: string): Uint8Array {
  let n = 0n
  for (const c of s) {
    const v = A.indexOf(c)
    if (v < 0) throw new Error('Invalid base58')
    n = n * 58n + BigInt(v)
  }
  const out: number[] = []
  while (n > 0n) {
    out.unshift(Number(n & 255n))
    n >>= 8n
  }
  for (const c of s) {
    if (c !== '1') break
    out.unshift(0)
  }
  return new Uint8Array(out)
}
export const isSolanaAddress = (s: string): boolean => {
  try {
    return fromBase58(s).length === 32
  } catch {
    return false
  }
}
export const LAMPORTS_PER_SOL = 1_000_000_000n
export const formatSol = (lamports: bigint): string => {
  const s = lamports.toString().padStart(10, '0')
  const frac = s.slice(-9).replace(/0+$/, '')
  return s.slice(0, -9) + (frac ? '.' + frac : '')
}
