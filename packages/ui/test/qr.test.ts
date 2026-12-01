import { describe, expect, it } from 'vitest'
import jsQR from 'jsqr'
import { createQr, qrSvg, type Ecc } from '../src/qr'

function decode(text: string, ecc: Ecc) {
  const qr = createQr(text, { ecc })
  const scale = 4
  const margin = 4
  const dim = (qr.size + margin * 2) * scale
  const px = new Uint8ClampedArray(dim * dim * 4).fill(255)
  for (let y = 0; y < qr.size; y++)
    for (let x = 0; x < qr.size; x++)
      if (qr.modules[y]![x])
        for (let dy = 0; dy < scale; dy++)
          for (let dx = 0; dx < scale; dx++) {
            const i = (((y + margin) * scale + dy) * dim + (x + margin) * scale + dx) * 4
            px[i] = px[i + 1] = px[i + 2] = 0
          }
  return { qr, out: jsQR(px, dim, dim)?.data }
}

describe('QR generator (decoded with jsQR)', () => {
  const uri =
    'wc:7f6e504bfad60b485450578e05678ed3e8e8c4751d3c6160be17160d63ec90f9@2?expiryTimestamp=1705669320&relay-protocol=irn&symKey=587d5484ce2a2a6ee3ba1962fdd7e8588e06200c46823bd18fbd67def96ad303'
  it.each(['L', 'M', 'Q', 'H'] as Ecc[])('WalletConnect URI at ECC %s', (ecc) => {
    const { out, qr } = decode(uri, ecc)
    expect(out).toBe(uri)
    expect(qr.version).toBeGreaterThan(6)
  })
  it.each(['hi', 'https://qora.dev', 'ব্যাংলা ✓ unicode', 'x'.repeat(1200)])('round-trips %#', (t) => {
    expect(decode(t, 'M').out).toBe(t)
  })
  it('version 1 is 21x21', () => expect(createQr('1', { ecc: 'L' }).size).toBe(21))
  it('renders svg', () => expect(qrSvg('hello', { dots: true, image: 'data:,x' })).toMatch(/^<svg[\s\S]+<image/))
})
