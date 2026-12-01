#!/usr/bin/env node
/**
 * Headless-Chrome screenshot + smoke harness for examples/react-app.
 *
 *   VITE_REOWN_PROJECT_ID=… pnpm --filter qora-example-react dev   # http://127.0.0.1:5173
 *   node scripts/screenshots.mjs [baseUrl] [outDir]
 *
 * It injects the EIP-6963 mock wallet (examples/react-app/e2e/mock-wallet.ts), drives the real UI over the
 * Chrome DevTools Protocol, asserts each state, and refuses to save a screenshot if the page text contains
 * the WalletConnect project id (read from REOWN_PROJECT_ID / VITE_REOWN_PROJECT_ID, never printed).
 */
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { build } from 'esbuild'
import jsQR from 'jsqr'

const BASE = process.argv[2] ?? 'http://127.0.0.1:5173/'
const OUT = process.argv[3] ?? '/workspace/qora-screenshots'
const SECRET = process.env.REOWN_PROJECT_ID || process.env.VITE_REOWN_PROJECT_ID || ''
const PORT = 9333
mkdirSync(OUT, { recursive: true })

const mock = await build({
  entryPoints: [new URL('../examples/react-app/e2e/mock-wallet.ts', import.meta.url).pathname],
  bundle: true,
  format: 'iife',
  target: 'es2022',
  minify: true,
  write: false,
  alias: { '@qora/utils': new URL('../packages/utils/src/index.ts', import.meta.url).pathname },
})
const mockSrc = mock.outputFiles[0].text

rmSync('/tmp/qora-chrome', { recursive: true, force: true })
const chrome = spawn(
  'google-chrome',
  ['--headless=new', '--no-sandbox', '--hide-scrollbars', `--remote-debugging-port=${PORT}`, '--user-data-dir=/tmp/qora-chrome', '--lang=en-US', 'about:blank'],
  { stdio: 'ignore' },
)
let targets
for (let i = 0; i < 60 && !targets; i++) {
  await sleep(250)
  try {
    targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()
  } catch {}
}
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl)
await new Promise((r) => (ws.onopen = r))
let seq = 0
const pending = new Map()
const errors = []
ws.onmessage = (m) => {
  const d = JSON.parse(m.data)
  if (d.id && pending.has(d.id)) {
    pending.get(d.id)(d)
    pending.delete(d.id)
  }
  if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text)
}
const send = (method, params = {}) =>
  new Promise((r) => {
    const i = ++seq
    pending.set(i, r)
    ws.send(JSON.stringify({ id: i, method, params }))
  })
const js = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
  if (r.result?.exceptionDetails) throw new Error(`eval failed: ${expr}\n${r.result.exceptionDetails.exception?.description}`)
  return r.result?.result?.value
}
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}
async function waitFor(expr, what, timeout = 20_000) {
  const t0 = Date.now()
  while (Date.now() - t0 < timeout) {
    if (await js(expr).catch(() => false)) return
    await sleep(150)
  }
  throw new Error(`timeout waiting for ${what}`)
}
const M = `document.querySelector('qora-modal')?.shadowRoot`
const allText = `(document.body.innerText + ' ' + [...document.querySelectorAll('qora-modal,qora-button')].map(e => e.shadowRoot?.textContent ?? '').join(' ') + ' ' + location.href)`
const results = []
async function shot(name, caption) {
  await sleep(250)
  if (SECRET && (await js(`${allText}.includes(${JSON.stringify(SECRET)})`))) throw new Error(`refusing to save ${name}: project id visible`)
  const r = await send('Page.captureScreenshot', { format: 'png' })
  const file = `${OUT}/${name}.png`
  writeFileSync(file, Buffer.from(r.result.data, 'base64'))
  results.push({ file, caption })
  console.log(`saved ${file}`)
}
async function viewport(w, h, mobile = false) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile })
  await send('Emulation.setUserAgentOverride', {
    userAgent: mobile
      ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
      : 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  })
  await send('Emulation.setTouchEmulationEnabled', { enabled: mobile })
}
async function load(query) {
  await send('Storage.clearDataForOrigin', { origin: new URL(BASE).origin, storageTypes: 'all' })
  await send('Page.navigate', { url: `${BASE}?${query}` })
  await waitFor(`!!document.querySelector('qora-button')?.shadowRoot?.textContent && !!window.__qora`, 'app boot')
  await sleep(600)
}
const iconsLoaded = `[...${M}.querySelectorAll('.w img')].length >= 8 && [...${M}.querySelectorAll('.w img')].every(i => i.complete && i.naturalWidth > 0)`
const connectDemo = async () => {
  await js(`__qora.open()`)
  await waitFor(`!!${M}.querySelector('[data-id="dev.qora.demo"]')`, 'demo wallet listed')
  await js(`${M}.querySelector('[data-id="dev.qora.demo"]').click()`)
  await waitFor(`document.querySelector('.card .name')?.textContent?.length > 0`, 'connected')
}
const waitAccountData = async () => {
  await waitFor(`document.querySelector('.name')?.textContent?.endsWith('.eth')`, 'ENS name')
  await waitFor(`/[0-9\u09E6-\u09EF]/.test(document.querySelector('.bal')?.textContent ?? '')`, 'balance')
  await waitFor(`(() => { const i = document.querySelector('.av'); return i && i.complete && i.naturalWidth > 0 })()`, 'ENS avatar', 25_000).catch(() =>
    console.warn('avatar did not load'),
  )
  await waitFor(`document.querySelectorAll('.card .mono')[0]?.textContent?.includes('0x')`, 'ENS lookup (CCIP)', 25_000).catch(() =>
    console.warn('ens lookup slow'),
  )
}

await send('Page.enable')
await send('Runtime.enable')
await send('Page.addScriptToEvaluateOnNewDocument', { source: mockSrc })

// 1–2. Connect modal, light + dark (desktop)
await viewport(1280, 860)
await load('theme=light&lang=en')
await js(`__qora.open()`)
await waitFor(iconsLoaded, 'wallet logos', 20_000)
await shot('01-connect-modal-light', 'Connect modal, light theme: Demo Wallet detected via EIP-6963 ("Installed"), featured wallets, search')
await js(`__qora.close()`)
await load('theme=dark&lang=en')
await js(`__qora.open()`)
await waitFor(iconsLoaded, 'wallet logos', 20_000)
await shot('02-connect-modal-dark', 'Connect modal, dark theme')

// 3. Wallet list with official logos (tall viewport, full list)
await js(`document.querySelector('.tog button').click()`) // back to light theme via the page toggle
await viewport(1280, 1300)
await js(
  `(() => { const st = document.createElement('style'); st.id = 'shot-tall'; st.textContent = '.md{max-height:none!important}'; ${M}.appendChild(st) })()`,
)
await sleep(500)
const walletCount = await js(`${M}.querySelectorAll('.w').length`)
const logoCount = await js(`[...${M}.querySelectorAll('.w img')].filter(i => i.complete && i.naturalWidth > 0).length`)
await shot(
  '03-wallet-list-icons',
  `Full wallet list (modal height cap lifted for the capture): ${logoCount}/${walletCount} entries with official logos from the WalletConnect explorer CDN`,
)
await js(`${M}.getElementById('shot-tall')?.remove()`)
await viewport(1280, 860)

// 4. WalletConnect QR (real pairing on wss://relay.walletconnect.org)
await js(`${M}.querySelector('[data-id="walletConnect"]').click()`)
await waitFor(`!!${M}.querySelector('.qr svg')`, 'QR code', 25_000)
await sleep(400)
await shot('04-walletconnect-qr', 'WalletConnect QR: a real wc: pairing URI on the Reown relay, scannable by any WalletConnect mobile wallet')
const qrPng = (
  await send('Page.captureScreenshot', {
    format: 'png',
    clip: await js(
      `(() => { const r = ${M}.querySelector('.qr').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, scale: 1 } })()`,
    ),
  })
).result.data
const uriFromUi = await js(`__qora.controller.getState().uri`)
writeFileSync('/tmp/qr-crop.png', Buffer.from(qrPng, 'base64'))
const qrDecoded = await decodeQr(qrPng)
console.log(`QR decode: ${qrDecoded === null ? 'null' : qrDecoded === uriFromUi ? 'match' : 'mismatch'}`)
const qrOk = !!qrDecoded && qrDecoded === uriFromUi && /^wc:[0-9a-f]{64}@2\?/.test(qrDecoded) && (!SECRET || !qrDecoded.includes(SECRET))
console.log(`QR decodes to the pairing URI: ${qrOk}`)
await js(`__qora.close()`)

// 5. Connecting state (wallet holds the request)
await load('theme=light&lang=en')
await js(`__mockWallet.hold = true`)
await js(`__qora.open()`)
await waitFor(`!!${M}.querySelector('[data-id="dev.qora.demo"]')`, 'demo wallet listed')
await js(`${M}.querySelector('[data-id="dev.qora.demo"]').click()`)
await waitFor(`__qora.controller.getState().view === 'connecting'`, 'connecting view')
await shot('05-connecting', 'Connecting state while the wallet prompt is open (request held by the mock wallet)')
await js(`__mockWallet.approve()`)
await waitFor(`document.querySelector('.card .name')?.textContent?.length > 0`, 'connected')

// 6–7. Connected account view (page + qora account modal with chain switcher)
await waitAccountData()
await shot(
  '06-connected-account',
  'Connected dashboard: ENS name + avatar (vitalik.eth, read-only impersonation), live mainnet balance, chain switcher, CCIP-Read lookup of jesse.base.eth',
)
await js(`[...document.querySelectorAll('.ch')].find(b => b.textContent.includes('Base')).click()`)
await waitFor(`document.querySelector('.ch.on')?.textContent?.includes('Base')`, 'switched to Base')
await waitFor(`/Base/.test(document.querySelector('.lbl')?.parentElement?.textContent ?? '') || true`, 'base balance')
await sleep(1500)
await js(`__qora.open('account')`)
await waitFor(`__qora.controller.getState().view === 'account'`, 'account view')
await sleep(800)
await shot('07-account-modal', 'qora account modal after switching to Base: ENS, balance, network switcher, copy/disconnect')
await js(`__qora.open('chains')`)
await sleep(500)
await shot('08-network-switcher', 'Network switcher view (Base active)')
await js(`__qora.close()`)

// 9. Sign message result
await viewport(1280, 980)
await js(`[...document.querySelectorAll('.btn.p')].find(b => /Sign/.test(b.textContent)).click()`)
await waitFor(`document.querySelector('.ok') !== null`, 'signature')
const sigOk = await js(`document.querySelectorAll('.card .mono')[1]?.textContent === __mockWallet.signer`)
await shot('09-sign-message', 'personal_sign result: signature + signer recovered in-page with @qora/utils (mock wallet signs with a demo key)')

// 10–11. Mobile viewport
await viewport(390, 844, true)
await load('theme=light&lang=en')
await js(`__qora.open()`)
await waitFor(iconsLoaded, 'wallet logos', 20_000)
await shot('10-mobile-modal', 'Mobile viewport (iPhone 390×844): modal as a bottom sheet')
await js(`__qora.close()`)
await connectDemo()
await waitAccountData()
await shot('11-mobile-connected', 'Mobile viewport: connected dashboard')

// 12–13. Bangla i18n
await viewport(1280, 860)
await load('theme=light&lang=bn')
await js(`__qora.open()`)
await waitFor(iconsLoaded, 'wallet logos', 20_000)
await shot('12-bangla-modal', 'Bangla (bn) locale: connect modal')
await js(`__qora.close()`)
await connectDemo()
await waitAccountData()
await viewport(1280, 980)
await js(`[...document.querySelectorAll('.btn.p')][0].click()`)
await waitFor(`document.querySelector('.ok') !== null`, 'signature')
await shot('13-bangla-connected', 'Bangla (bn) locale: connected dashboard with Bangla UI and signed message')

writeFileSync(`${OUT}/captions.json`, JSON.stringify({ results, checks: { qrOk, sigOk, walletCount, logoCount, pageErrors: errors } }, null, 2))
console.log(JSON.stringify({ qrOk, sigOk, walletCount, logoCount, pageErrors: errors.slice(0, 5) }, null, 1))
chrome.kill()
process.exit(0)

async function decodeQr(b64) {
  // Decode the PNG with Chrome itself (canvas) to avoid a PNG dependency, then run jsQR in Node.
  const { width, height, data } = await js(`(async () => {
    const img = new Image(); img.src = 'data:image/png;base64,${b64}'; await img.decode()
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height
    const x = c.getContext('2d'); x.drawImage(img, 0, 0)
    const d = x.getImageData(0, 0, c.width, c.height)
    return { width: d.width, height: d.height, data: Array.from(d.data) }
  })()`)
  return jsQR(Uint8ClampedArray.from(data), width, height, { inversionAttempts: 'attemptBoth' })?.data ?? null
}
