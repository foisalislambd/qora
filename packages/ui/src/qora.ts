import { type Config, disconnect, getAccount, getBalance, getEnsAvatar, getEnsName, switchChain, watchAccount } from '@qora/core'
import { formatUnits, shortenAddress } from '@qora/utils'
import { type Controller, type ControllerOptions, type View, type WalletOption, createController, deepLink, isMobile } from './headless.js'
import { type Locale, type Messages, getMessages } from './i18n.js'
import { qrSvg } from './qr.js'
import { buttonCss, css, type ThemeMode } from './styles.js'
import { addressAvatar, copyText, esc, icons, safeImg, walletIcon } from './util.js'

export interface QoraOptions extends ControllerOptions {
  config: Config
  themeMode?: ThemeMode
  /** CSS custom properties, e.g. `{ '--qora-accent': '#ff007a' }`. */
  themeVariables?: Record<string, string>
  locale?: Locale | Messages
  messages?: Partial<Messages>
  termsUrl?: string
  privacyUrl?: string
  /** Show native balance in the account view / button (default true). */
  showBalance?: boolean
  /** Resolve ENS name & avatar (requires mainnet in config.chains; default true). */
  ens?: boolean
  /** Don't auto-mount <qora-modal> into document.body. */
  manualMount?: boolean
}

interface AccountInfo {
  key: string
  ensName?: string | null
  ensAvatar?: string | null
  balance?: string
  symbol?: string
}

export interface QoraInstance {
  config: Config
  controller: Controller
  options: QoraOptions
  messages: Messages
  open(view?: View): void
  close(): void
  setThemeMode(mode: ThemeMode): void
  setLocale(locale: Locale | Messages): void
  getAccountInfo(): AccountInfo | undefined
  subscribe(fn: () => void): () => void
  destroy(): void
}

let current: QoraInstance | undefined
export const getQora = () => current

function formatBalance(value: bigint, decimals: number): string {
  const s = formatUnits(value, decimals)
  const [i, f = ''] = s.split('.')
  return f ? `${i}.${f.slice(0, 4).replace(/0+$/, '') || '0'}`.replace(/\.0$/, '') : i!
}

/** Create the qora UI: registers <qora-modal> + <qora-button> and mounts the modal. */
export function createQora(options: QoraOptions): QoraInstance {
  const { config } = options
  const controller = createController(config, options)
  const listeners = new Set<() => void>()
  const notify = () => listeners.forEach((l) => l())
  let messages = getMessages(options.locale, options.messages)
  let info: AccountInfo | undefined

  async function refreshInfo() {
    const a = getAccount(config)
    if (!a.address || !a.chainId) {
      info = undefined
      return notify()
    }
    const key = `${a.address}:${a.chainId}`
    if (info?.key !== key) info = { key }
    notify()
    const tasks: Promise<void>[] = []
    if (options.showBalance !== false)
      tasks.push(
        getBalance(config, { address: a.address, chainId: a.chainId })
          .then((b) => {
            if (info?.key === key) Object.assign(info, { balance: formatBalance(b.value, b.decimals), symbol: b.symbol })
          })
          .catch(() => {}),
      )
    if (options.ens !== false && config.chains.some((c) => c.id === 1))
      tasks.push(
        getEnsName(config, { address: a.address, chainId: 1 }).then(async (name) => {
          if (info?.key !== key) return
          info.ensName = name
          if (name) info.ensAvatar = await getEnsAvatar(config, { name, chainId: 1 }).catch(() => null)
        }),
      )
    await Promise.all(tasks)
    notify()
  }

  const unwatch = watchAccount(config, { onChange: () => void refreshInfo() })
  const unsubCtl = controller.subscribe(notify)
  void refreshInfo()

  const inst: QoraInstance = {
    config,
    controller,
    options,
    get messages() {
      return messages
    },
    open: (v) => controller.open(v),
    close: () => controller.close(),
    setThemeMode(mode) {
      options.themeMode = mode
      notify()
    },
    setLocale(l) {
      messages = getMessages(l, options.messages)
      notify()
    },
    getAccountInfo: () => info,
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    destroy() {
      unwatch()
      unsubCtl()
      listeners.clear()
      if (current === inst) current = undefined
    },
  }
  current = inst
  ;(globalThis as { __qora?: QoraInstance }).__qora = inst
  defineElements()
  if (!options.manualMount && typeof document !== 'undefined' && !document.querySelector('qora-modal')) {
    document.body.appendChild(document.createElement('qora-modal'))
  }
  return inst
}

function resolveTheme(mode: ThemeMode = 'auto'): 'light' | 'dark' {
  if (mode !== 'auto') return mode
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function applyHost(el: HTMLElement, q: QoraInstance) {
  el.dataset.theme = resolveTheme(q.options.themeMode)
  for (const [k, v] of Object.entries(q.options.themeVariables ?? {})) el.style.setProperty(k, v)
}

/** Register the custom elements (idempotent, SSR-safe). */
export function defineElements() {
  if (typeof customElements === 'undefined' || customElements.get('qora-modal')) return

  class QoraModal extends HTMLElement {
    private root = this.attachShadow({ mode: 'open' })
    private off?: () => void
    private query = ''
    private copied = false
    connectedCallback() {
      const q = getQora()
      if (!q) return
      this.off = q.subscribe(() => this.render())
      this.root.addEventListener('click', (e) => this.onClick(e))
      this.root.addEventListener('input', (e) => {
        const t = e.target as HTMLInputElement
        if (t.matches('.sr')) {
          this.query = t.value
          this.render(true)
        }
      })
      document.addEventListener('keydown', this.onKey)
      this.render()
    }
    disconnectedCallback() {
      this.off?.()
      document.removeEventListener('keydown', this.onKey)
    }
    private onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && getQora()?.controller.getState().open) getQora()!.close()
    }
    private async onClick(e: Event) {
      const q = getQora()!
      const t = e.target as HTMLElement
      if (t.classList.contains('ov')) return q.close()
      const el = t.closest<HTMLElement>('[data-a]')
      if (!el) return
      const { a, id } = el.dataset
      const ctl = q.controller
      switch (a) {
        case 'close':
          return q.close()
        case 'back':
          return ctl.setView(getAccount(q.config).isConnected ? 'account' : 'wallets')
        case 'wallet': {
          const w = ctl.getWalletOptions().find((x) => x.id === id)
          if (w) void ctl.connectWallet(w)
          return
        }
        case 'retry':
          return void ctl.retry()
        case 'copy-uri':
        case 'copy-addr': {
          const text = a === 'copy-uri' ? ctl.getState().uri : getAccount(q.config).address
          if (text && (await copyText(text))) {
            this.copied = true
            this.render()
            setTimeout(() => ((this.copied = false), this.render()), 1500)
          }
          return
        }
        case 'open-wallet': {
          const s = ctl.getState()
          const link = s.wallet?.entry && s.uri && deepLink(s.wallet.entry, s.uri)
          if (link) window.open(link, '_self')
          return
        }
        case 'disconnect':
          await disconnect(q.config)
          return ctl.setView('wallets')
        case 'chains':
          return ctl.setView('chains')
        case 'chain':
          try {
            await switchChain(q.config, { chainId: Number(id) })
            ctl.setView(getAccount(q.config).isConnected ? 'account' : 'wallets')
          } catch {}
          return
      }
    }

    private render(keepFocus = false) {
      const q = getQora()
      if (!q) return
      applyHost(this, q)
      const s = q.controller.getState()
      if (!s.open) {
        this.root.innerHTML = ''
        return
      }
      const m = q.messages
      const header = (title: string, back = false) =>
        `<div class="hd">${back ? `<button class="ib" data-a="back" aria-label="${esc(m.back)}">${icons.back}</button>` : '<span class="sp"></span>'}<h2>${esc(title)}</h2><button class="ib" data-a="close" aria-label="${esc(m.close)}">${icons.close}</button></div>`
      let body = ''
      const acct = getAccount(q.config)
      switch (s.view) {
        case 'wallets': {
          const all = q.controller.getWalletOptions()
          const list = this.query ? all.filter((w) => w.name.toLowerCase().includes(this.query.toLowerCase())) : all
          const item = (w: WalletOption) =>
            `<button class="w" data-a="wallet" data-id="${esc(w.id)}">${walletIcon(w.name, w.icon, w.color)}<span class="n">${esc(w.name)}</span>${w.recent ? `<span class="tg">${esc(m.recent)}</span>` : w.installed ? `<span class="tg g">${esc(m.installed)}</span>` : ''}</button>`
          body =
            header(m.connectWallet) +
            `<div class="bd">${all.length > 6 ? `<input class="sr" placeholder="${esc(m.searchWallets)}" value="${esc(this.query)}" aria-label="${esc(m.searchWallets)}"/>` : ''}<div class="wl" role="list">${list.map(item).join('') || `<p class="mu">${esc(m.noWallets)}</p>`}</div></div>`
          break
        }
        case 'qr': {
          const w = s.wallet!
          const qr = s.uri ? qrSvg(s.uri, { dots: true, margin: 1, color: '#000' }) : '<div class="sk"></div>'
          const mobileLink = isMobile() && w.entry?.mobile
          body =
            header(w.name, true) +
            `<div class="bd"><div class="c"><div class="qr" aria-busy="${!s.uri}">${qr}</div><p class="mu">${esc(m.scanWithPhone)}</p><div class="row">${mobileLink ? `<button class="bt p" data-a="open-wallet">${esc(m.openWallet)}</button>` : ''}<button class="bt" data-a="copy-uri" ${s.uri ? '' : 'disabled'}>${icons.copy} ${esc(this.copied ? m.copied : m.copyLink)}</button></div></div></div>`
          break
        }
        case 'connecting': {
          const w = s.wallet!
          body =
            header(w.name, true) +
            `<div class="bd"><div class="c"><span class="bw">${walletIcon(w.name, w.icon, w.color, 'ic big')}<span class="ring"></span></span><p><b>${esc(m.connecting)}</b></p><p class="mu">${esc(m.confirmInWallet)}</p></div></div>`
          break
        }
        case 'error': {
          const w = s.wallet
          body =
            header(w?.name ?? m.connectWallet, true) +
            `<div class="bd"><div class="c">${w ? walletIcon(w.name, w.icon, w.color, 'ic big') : ''}<p class="er">${esc(s.rejected ? m.requestRejected : s.error)}</p><button class="bt p" data-a="retry">${esc(m.retry)}</button></div></div>`
          break
        }
        case 'get-wallet': {
          const e = s.wallet?.entry
          const links = Object.entries(e?.downloads ?? {}).map(([k, v]) => `<a class="bt" href="${esc(v)}" target="_blank" rel="noopener">${esc(k)}</a>`)
          body =
            header(m.getWallet, true) +
            `<div class="bd"><div class="c"><div class="row">${links.join('') || (e?.homepage ? `<a class="bt" href="${esc(e.homepage)}" target="_blank" rel="noopener">${esc(e.name)}</a>` : '')}</div></div></div>`
          break
        }
        case 'account': {
          if (!acct.address) {
            q.controller.setView('wallets')
            return
          }
          const info = q.getAccountInfo()
          const avatar = safeImg(info?.ensAvatar ?? undefined) ?? addressAvatar(acct.address)
          const chain = acct.chain
          body =
            header(m.account) +
            `<div class="bd"><div class="c"><img class="av" alt="" src="${esc(avatar)}"/><div><div class="addr">${esc(info?.ensName ?? shortenAddress(acct.address))}</div>${info?.balance !== undefined ? `<div class="bal">${esc(info.balance)} ${esc(info.symbol)}</div>` : ''}</div>
<div class="row"><button class="bt" data-a="copy-addr">${icons.copy} ${esc(this.copied ? m.copied : shortenAddress(acct.address))}</button><button class="bt" data-a="chains">${chain ? `<span class="dot"></span>${esc(chain.name)}` : esc(m.wrongNetwork)} ${icons.chevron}</button></div>
<button class="bt" data-a="disconnect" style="width:100%">${esc(m.disconnect)}</button></div></div>`
          break
        }
        case 'chains': {
          const id = acct.chainId ?? q.config.getState().chainId
          body =
            header(m.switchNetwork, true) +
            `<div class="bd"><div class="wl">${q.config.chains.map((c) => `<button class="ch ${c.id === id ? 'on' : ''}" data-a="chain" data-id="${c.id}">${walletIcon(c.name, c.iconUrl, '#888')}<span class="n">${esc(c.name)}</span>${c.id === id ? '<span class="dot"></span>' : ''}</button>`).join('')}</div></div>`
          break
        }
      }
      const legal = q.options.termsUrl || q.options.privacyUrl
      const foot =
        legal && s.view === 'wallets'
          ? `<div class="foot">${q.options.termsUrl ? `<a href="${esc(q.options.termsUrl)}" target="_blank" rel="noopener">Terms</a>` : ''}${q.options.termsUrl && q.options.privacyUrl ? ' · ' : ''}${q.options.privacyUrl ? `<a href="${esc(q.options.privacyUrl)}" target="_blank" rel="noopener">Privacy</a>` : ''}</div>`
          : ''
      const sel = keepFocus ? (this.root.activeElement as HTMLInputElement | null)?.selectionStart : null
      this.root.innerHTML = `<style>${css}</style><div class="ov"><div class="md" role="dialog" aria-modal="true" aria-label="${esc(m.connectWallet)}">${body}${foot}</div></div>`
      if (keepFocus) {
        const input = this.root.querySelector<HTMLInputElement>('.sr')
        input?.focus()
        if (input && sel != null) input.setSelectionRange(sel, sel)
      }
    }
  }

  class QoraButton extends HTMLElement {
    private root = this.attachShadow({ mode: 'open' })
    private off?: () => void
    private offAcct?: () => void
    static get observedAttributes() {
      return ['label', 'balance', 'network']
    }
    connectedCallback() {
      const q = getQora()
      if (!q) return
      this.off = q.subscribe(() => this.render())
      this.offAcct = watchAccount(q.config, { onChange: () => this.render() })
      this.root.addEventListener('click', (e) => {
        const a = (e.target as HTMLElement).closest<HTMLElement>('[data-a]')?.dataset.a
        if (a === 'net') q.open('chains')
        else q.open()
      })
      this.render()
    }
    disconnectedCallback() {
      this.off?.()
      this.offAcct?.()
    }
    attributeChangedCallback() {
      this.render()
    }
    render() {
      const q = getQora()
      if (!q) return
      applyHost(this, q)
      const a = getAccount(q.config)
      const m = q.messages
      let html: string
      if (a.isConnected && a.address) {
        const info = q.getAccountInfo()
        const avatar = safeImg(info?.ensAvatar ?? undefined) ?? addressAvatar(a.address)
        const showBal = this.getAttribute('balance') !== 'hide' && info?.balance !== undefined
        const net = this.getAttribute('network') !== 'hide'
        const wrong = !a.chain
        html = `<span class="g">${net ? `<button class="${wrong ? 'wr' : 'nw'}" data-a="net" aria-label="${esc(m.switchNetwork)}">${esc(wrong ? m.wrongNetwork : a.chain!.name)}</button>` : ''}<button class="ac" data-a="acct">${showBal ? `<span class="bl">${esc(info!.balance)} ${esc(info!.symbol)}</span>` : ''}<img class="av" alt="" src="${esc(avatar)}"/>${esc(info?.ensName ?? shortenAddress(a.address))}</button></span>`
      } else {
        const busy = a.isConnecting || a.isReconnecting
        html = `<button class="cn" data-a="connect" ${busy ? 'aria-busy="true"' : ''}>${esc(busy ? m.connecting : (this.getAttribute('label') ?? m.connectWallet))}</button>`
      }
      this.root.innerHTML = `<style>${buttonCss}</style>${html}`
    }
  }

  customElements.define('qora-modal', QoraModal)
  customElements.define('qora-button', QoraButton)
}
