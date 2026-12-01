/**
 * QR Code generator (ISO/IEC 18004, model 2, byte mode), written from scratch.
 * Algorithm structure follows the public-domain description by Project Nayuki.
 */
export type Ecc = 'L' | 'M' | 'Q' | 'H'
const ECL_INDEX: Record<Ecc, number> = { L: 0, M: 1, Q: 2, H: 3 }
const ECL_FORMAT: Record<Ecc, number> = { L: 1, M: 0, Q: 3, H: 2 }

// prettier-ignore
const ECC_PER_BLOCK = [
  [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
]
// prettier-ignore
const NUM_BLOCKS = [
  [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
]

const bit = (x: number, i: number) => ((x >>> i) & 1) !== 0

function rawModules(ver: number): number {
  let r = (16 * ver + 128) * ver + 64
  if (ver >= 2) {
    const n = Math.floor(ver / 7) + 2
    r -= (25 * n - 10) * n - 55
    if (ver >= 7) r -= 36
  }
  return r
}
const dataCodewords = (ver: number, e: number) => Math.floor(rawModules(ver) / 8) - ECC_PER_BLOCK[e]![ver]! * NUM_BLOCKS[e]![ver]!

function gfMul(x: number, y: number): number {
  let z = 0
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d)
    z ^= ((y >>> i) & 1) * x
  }
  return z
}
function rsDivisor(degree: number): number[] {
  const r = new Array<number>(degree).fill(0)
  r[degree - 1] = 1
  let root = 1
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < r.length; j++) {
      r[j] = gfMul(r[j]!, root)
      if (j + 1 < r.length) r[j]! ^= r[j + 1]!
    }
    root = gfMul(root, 0x02)
  }
  return r
}
function rsRemainder(data: number[], div: number[]): number[] {
  const r = div.map(() => 0)
  for (const b of data) {
    const f = b ^ r.shift()!
    r.push(0)
    div.forEach((c, i) => (r[i]! ^= gfMul(c, f)))
  }
  return r
}

export interface QrCode {
  version: number
  size: number
  ecc: Ecc
  mask: number
  /** modules[y][x] — true = dark. */
  modules: boolean[][]
  /** functionModules[y][x] — true for finder/alignment/timing/format/version modules. */
  functionModules: boolean[][]
}

/** Encode text (UTF-8, byte mode) into a QR code matrix. */
export function createQr(text: string, opts: { ecc?: Ecc; minVersion?: number } = {}): QrCode {
  const ecc = opts.ecc ?? 'M'
  const e = ECL_INDEX[ecc]
  const bytes = new TextEncoder().encode(text)
  let ver = opts.minVersion ?? 1
  for (; ; ver++) {
    if (ver > 40) throw new Error('Data too long for a QR code')
    const ccBits = ver <= 9 ? 8 : 16
    if (4 + ccBits + bytes.length * 8 <= dataCodewords(ver, e) * 8) break
  }
  // --- data bits
  const bits: number[] = []
  const push = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1)
  }
  push(0b0100, 4)
  push(bytes.length, ver <= 9 ? 8 : 16)
  bytes.forEach((b) => push(b, 8))
  const cap = dataCodewords(ver, e) * 8
  push(0, Math.min(4, cap - bits.length))
  push(0, (8 - (bits.length % 8)) % 8)
  for (let pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) push(pad, 8)
  const data: number[] = []
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2))

  // --- error correction & interleave
  const numBlocks = NUM_BLOCKS[e]![ver]!
  const eccLen = ECC_PER_BLOCK[e]![ver]!
  const raw = Math.floor(rawModules(ver) / 8)
  const numShort = numBlocks - (raw % numBlocks)
  const shortLen = Math.floor(raw / numBlocks)
  const div = rsDivisor(eccLen)
  const blocks: number[][] = []
  for (let i = 0, k = 0; i < numBlocks; i++) {
    const dat = data.slice(k, k + shortLen - eccLen + (i < numShort ? 0 : 1))
    k += dat.length
    const ec = rsRemainder(dat, div)
    if (i < numShort) dat.push(0)
    blocks.push(dat.concat(ec))
  }
  const codewords: number[] = []
  for (let i = 0; i < blocks[0]!.length; i++)
    blocks.forEach((b, j) => {
      if (i !== shortLen - eccLen || j >= numShort) codewords.push(b[i]!)
    })

  // --- matrix
  const size = ver * 4 + 17
  const m: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false))
  const fn: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false))
  const setF = (x: number, y: number, dark: boolean) => {
    m[y]![x] = dark
    fn[y]![x] = true
  }
  for (let i = 0; i < size; i++) {
    setF(6, i, i % 2 === 0)
    setF(i, 6, i % 2 === 0)
  }
  const finder = (cx: number, cy: number) => {
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy))
        const x = cx + dx
        const y = cy + dy
        if (x >= 0 && x < size && y >= 0 && y < size) setF(x, y, d !== 2 && d !== 4)
      }
  }
  finder(3, 3)
  finder(size - 4, 3)
  finder(3, size - 4)
  const align: number[] = []
  if (ver > 1) {
    const n = Math.floor(ver / 7) + 2
    const step = Math.floor((ver * 8 + n * 3 + 5) / (n * 4 - 4)) * 2
    for (let pos = size - 7; align.length < n - 1; pos -= step) align.unshift(pos)
    align.unshift(6)
  }
  align.forEach((ax, i) =>
    align.forEach((ay, j) => {
      const n = align.length
      if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) return
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) setF(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
    }),
  )
  const drawFormat = (mask: number) => {
    const d = (ECL_FORMAT[ecc] << 3) | mask
    let rem = d
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
    const b = ((d << 10) | rem) ^ 0x5412
    for (let i = 0; i <= 5; i++) setF(8, i, bit(b, i))
    setF(8, 7, bit(b, 6))
    setF(8, 8, bit(b, 7))
    setF(7, 8, bit(b, 8))
    for (let i = 9; i < 15; i++) setF(14 - i, 8, bit(b, i))
    for (let i = 0; i < 8; i++) setF(size - 1 - i, 8, bit(b, i))
    for (let i = 8; i < 15; i++) setF(8, size - 15 + i, bit(b, i))
    setF(8, size - 8, true)
  }
  drawFormat(0)
  if (ver >= 7) {
    let rem = ver
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25)
    const b = (ver << 12) | rem
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3)
      const c = Math.floor(i / 3)
      setF(a, c, bit(b, i))
      setF(c, a, bit(b, i))
    }
  }
  // codewords zig-zag
  let i = 0
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let vert = 0; vert < size; vert++)
      for (let j = 0; j < 2; j++) {
        const x = right - j
        const up = ((right + 1) & 2) === 0
        const y = up ? size - 1 - vert : vert
        if (!fn[y]![x] && i < codewords.length * 8) {
          m[y]![x] = bit(codewords[i >>> 3]!, 7 - (i & 7))
          i++
        }
      }
  }
  const applyMask = (mask: number) => {
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        let inv: boolean
        switch (mask) {
          case 0:
            inv = (x + y) % 2 === 0
            break
          case 1:
            inv = y % 2 === 0
            break
          case 2:
            inv = x % 3 === 0
            break
          case 3:
            inv = (x + y) % 3 === 0
            break
          case 4:
            inv = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0
            break
          case 5:
            inv = ((x * y) % 2) + ((x * y) % 3) === 0
            break
          case 6:
            inv = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0
            break
          default:
            inv = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0
        }
        if (!fn[y]![x] && inv) m[y]![x] = !m[y]![x]
      }
  }
  const penalty = (): number => {
    let r = 0
    const countPatterns = (h: number[]) => {
      const n = h[1]!
      const core = n > 0 && h[2] === n && h[3] === n * 3 && h[4] === n && h[5] === n
      return (core && h[0]! >= n * 4 && h[6]! >= n ? 1 : 0) + (core && h[6]! >= n * 4 && h[0]! >= n ? 1 : 0)
    }
    const addHist = (len: number, h: number[]) => {
      if (h[0] === 0) len += size
      h.pop()
      h.unshift(len)
    }
    const line = (get: (a: number, b: number) => boolean) => {
      for (let a = 0; a < size; a++) {
        let color = false
        let run = 0
        const h = [0, 0, 0, 0, 0, 0, 0]
        for (let b = 0; b < size; b++) {
          if (get(a, b) === color) {
            run++
            if (run === 5) r += 3
            else if (run > 5) r++
          } else {
            addHist(run, h)
            if (!color) r += countPatterns(h) * 40
            color = get(a, b)
            run = 1
          }
        }
        if (color) {
          addHist(run, h)
          run = 0
        }
        run += size
        addHist(run, h)
        r += countPatterns(h) * 40
      }
    }
    line((y, x) => m[y]![x]!)
    line((x, y) => m[y]![x]!)
    let dark = 0
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        if (m[y]![x]) dark++
        if (y < size - 1 && x < size - 1) {
          const c = m[y]![x]
          if (c === m[y]![x + 1] && c === m[y + 1]![x] && c === m[y + 1]![x + 1]) r += 3
        }
      }
    const total = size * size
    r += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10
    return r
  }
  let best = 0
  let bestScore = Infinity
  for (let mask = 0; mask < 8; mask++) {
    applyMask(mask)
    drawFormat(mask)
    const s = penalty()
    if (s < bestScore) {
      best = mask
      bestScore = s
    }
    applyMask(mask)
  }
  applyMask(best)
  drawFormat(best)
  return { version: ver, size, ecc, mask: best, modules: m, functionModules: fn }
}

export interface QrSvgOptions {
  ecc?: Ecc
  margin?: number
  color?: string
  background?: string
  /** Rounded "dot" modules. */
  dots?: boolean
  /** Center image (forces ECC ≥ Q). */
  image?: string
  imageSize?: number
}

/** Render text as an SVG QR code string. */
export function qrSvg(text: string, o: QrSvgOptions = {}): string {
  const qr = createQr(text, { ecc: o.image ? (o.ecc === 'H' ? 'H' : 'Q') : o.ecc })
  const margin = o.margin ?? 2
  const dim = qr.size + margin * 2
  const fg = o.color ?? 'currentColor'
  const hole = o.image ? Math.ceil(qr.size * (o.imageSize ?? 0.22)) | 1 : 0
  const h0 = Math.floor((qr.size - hole) / 2)
  const inHole = (x: number, y: number) => hole > 0 && x >= h0 - 1 && x <= h0 + hole && y >= h0 - 1 && y <= h0 + hole
  // Dots are drawn only for data modules; finder, alignment, timing and format modules stay square so
  // every scanner (incl. strict ones such as jsQR / ZXing) locks on reliably.
  let d = ''
  for (let y = 0; y < qr.size; y++)
    for (let x = 0; x < qr.size; x++) {
      if (!qr.modules[y]![x] || inHole(x, y)) continue
      const X = x + margin
      const Y = y + margin
      d += o.dots && !qr.functionModules[y]![x] ? `M${X + 0.5},${Y + 0.05}a.45.45 0 1 1 0 .9a.45.45 0 1 1 0-.9z` : `M${X},${Y}h1v1h-1z`
    }
  const bg = o.background ? `<rect width="${dim}" height="${dim}" fill="${o.background}"/>` : ''
  const img = o.image ? `<image href="${o.image.replace(/"/g, '&quot;')}" x="${h0 + margin}" y="${h0 + margin}" width="${hole}" height="${hole}"/>` : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" shape-rendering="${o.dots ? 'geometricPrecision' : 'crispEdges'}" role="img" aria-label="QR code">${bg}<path fill="${fg}" d="${d}"/>${img}</svg>`
}
