export const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** Only allow safe image URLs (EIP-6963 icons are untrusted input). */
export const safeImg = (src?: string): string | undefined =>
  src && (/^data:image\/(png|jpeg|jpg|gif|webp|svg\+xml);/i.test(src) || /^https:\/\//i.test(src)) ? src : undefined

export function walletIcon(name: string, icon?: string, color = '#5b5bf7', cls = 'ic'): string {
  const src = safeImg(icon)
  if (src) return `<span class="${cls}"><img alt="" src="${esc(src)}" loading="lazy"/></span>`
  return `<span class="${cls}" style="background:${esc(/^#[0-9a-f]{3,8}$/i.test(color) ? color : '#5b5bf7')}">${esc(name.trim()[0]?.toUpperCase() ?? '?')}</span>`
}

/** Deterministic gradient avatar for an address (no external requests). */
export function addressAvatar(address: string): string {
  const h = parseInt(address.slice(2, 8), 16) % 360
  const h2 = (h + 60 + (parseInt(address.slice(8, 10), 16) % 120)) % 360
  return `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="hsl(${h},80%,60%)"/><stop offset="1" stop-color="hsl(${h2},80%,50%)"/></linearGradient></defs><rect width="10" height="10" fill="url(#g)"/></svg>`)}`
}

export const icons = {
  close:
    '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M1 1l12 12M13 1L1 13"/></svg>',
  back: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2L4 8l6 6"/></svg>',
  copy: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="5" y="5" width="9" height="9" rx="2"/><path d="M11 5V3a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h2"/></svg>',
  chevron:
    '<svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M2 4l3 3 3-3"/></svg>',
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}
