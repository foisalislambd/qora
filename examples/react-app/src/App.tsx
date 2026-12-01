import { useEffect, useState } from 'react'
import { getEnsAddress } from '@qora/core'
import {
  useAccount,
  useBalance,
  useBlockNumber,
  useConfig,
  useDisconnect,
  useEnsAvatar,
  useEnsName,
  useModal,
  useSignIn,
  useSignMessage,
  useSignTypedData,
  useSwitchChain,
} from '@qora/react'
import { recoverMessageAddress, formatUnits, type Address } from '@qora/utils'
import { dict, type Lang } from './i18n'
import { qora, chainColors } from './qora'

const params = new URLSearchParams(location.search)
const short = (a?: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '')

function useTheme(): [string, (t: 'light' | 'dark') => void] {
  const [theme, setTheme] = useState<'light' | 'dark'>(
    (params.get('theme') as 'light' | 'dark') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
  )
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    qora.setThemeMode(theme)
  }, [theme])
  return [theme, setTheme]
}

function useLang(): [Lang, (l: Lang) => void] {
  const [lang, setLang] = useState<Lang>((params.get('lang') as Lang) ?? (navigator.language.startsWith('bn') ? 'bn' : 'en'))
  useEffect(() => {
    document.documentElement.lang = lang
    qora.setLocale(lang)
  }, [lang])
  return [lang, setLang]
}

function useNarrow() {
  const q = '(max-width: 560px)'
  const [narrow, setNarrow] = useState(() => matchMedia(q).matches)
  useEffect(() => {
    const m = matchMedia(q)
    const f = () => setNarrow(m.matches)
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  return narrow
}

export function App() {
  const narrow = useNarrow()
  const [theme, setTheme] = useTheme()
  const [lang, setLang] = useLang()
  const t = dict[lang]
  const account = useAccount()
  const modal = useModal()
  const { data: block } = useBlockNumber({ watch: true })

  return (
    <div className="wrap">
      <nav>
        <div className="logo">
          <span className="mark">q</span>qora
        </div>
        <span className="tag">{t.tagline}</span>
        <span className="sp" />
        <div className="tog hide-sm" role="group" aria-label="Theme">
          <button className={theme === 'light' ? 'on' : ''} onClick={() => setTheme('light')}>
            ☀︎
          </button>
          <button className={theme === 'dark' ? 'on' : ''} onClick={() => setTheme('dark')}>
            ☾
          </button>
        </div>
        <div className="tog" role="group" aria-label="Language">
          <button className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>
            EN
          </button>
          <button className={lang === 'bn' ? 'on' : ''} onClick={() => setLang('bn')}>
            বাং
          </button>
        </div>
        <qora-button balance="hide" network={narrow ? 'hide' : 'show'} />
      </nav>

      {!account.isConnected ? (
        <section className="hero">
          <h1>
            {t.heroTitle.split('\n')[0]}
            {'\n'}
            <span>{t.heroTitle.split('\n')[1]}</span>
          </h1>
          <p>{t.heroSub}</p>
          <div className="chips">
            {t.features.map((f) => (
              <span className="chip" key={f}>
                {f}
              </span>
            ))}
          </div>
          <button className="cta" onClick={() => modal.open()}>
            {t.connect}
          </button>
        </section>
      ) : (
        <div className="grid" style={{ marginTop: 8 }}>
          <AccountCard lang={lang} />
          <SignCard lang={lang} />
          <EnsCard lang={lang} />
          <MoreCard lang={lang} />
        </div>
      )}

      <footer>
        <span>
          {t.block} #{block?.toString() ?? '…'}
        </span>
        <span>@qora/core · @qora/ui · @qora/react</span>
        <a href="https://github.com/foisalislambd/qora" style={{ color: 'inherit' }}>
          GitHub
        </a>
      </footer>
    </div>
  )
}

function AccountCard({ lang }: { lang: Lang }) {
  const t = dict[lang]
  const account = useAccount()
  const { data: balance } = useBalance({ refetchInterval: 15_000 })
  const { data: ensName } = useEnsName({ address: account.address, chainId: 1 })
  const { data: avatar } = useEnsAvatar({ name: ensName, chainId: 1 })
  const { switchChain, chains } = useSwitchChain()
  const { disconnect } = useDisconnect()
  const [copied, setCopied] = useState(false)
  const amount = balance
    ? Number(formatUnits(balance.value, balance.decimals)).toLocaleString(lang === 'bn' ? 'bn-BD' : 'en-US', { maximumFractionDigits: 4 })
    : '…'
  return (
    <section className="card" style={{ gridColumn: '1 / -1' }}>
      <h3>{t.account}</h3>
      <div className="row" style={{ justifyContent: 'space-between', gap: 16 }}>
        <div className="who">
          <img className="av" alt="" src={avatar ?? qora.getAccountInfo()?.ensAvatar ?? undefined} />
          <div>
            <div className="name">{ensName ?? short(account.address)}</div>
            <div className="addr">{account.address}</div>
            <div className="lbl">
              {t.via} {account.connector?.name}
            </div>
          </div>
        </div>
        <div className="balwrap">
          <div className="lbl">
            {t.balance} · {account.chain?.name}
          </div>
          <div className="bal">
            {amount}
            <small>{balance?.symbol}</small>
          </div>
        </div>
      </div>
      <div className="lbl">{t.network}</div>
      <div className="chains">
        {chains.map((c) => (
          <button key={c.id} className={`ch ${c.id === account.chainId ? 'on' : ''}`} onClick={() => switchChain({ chainId: c.id })}>
            <i style={{ background: chainColors[c.id] ?? '#888' }} />
            {c.name}
          </button>
        ))}
      </div>
      <div className="row">
        <button
          className="btn"
          onClick={() => {
            void navigator.clipboard?.writeText(account.address!)
            setCopied(true)
            setTimeout(() => setCopied(false), 1200)
          }}
        >
          {copied ? t.copied : t.copy}
        </button>
        <button className="btn" onClick={() => disconnect()}>
          {t.disconnect}
        </button>
      </div>
    </section>
  )
}

function SignCard({ lang }: { lang: Lang }) {
  const t = dict[lang]
  const [message, setMessage] = useState(lang === 'bn' ? 'qora থেকে শুভেচ্ছা 👋' : 'Hello from qora 👋')
  const sign = useSignMessage()
  const recovered = sign.data ? recoverMessageAddress({ message, signature: sign.data }) : undefined
  return (
    <section className="card">
      <h3>{t.sign}</h3>
      <label className="lbl">{t.message}</label>
      <textarea rows={2} value={message} onChange={(e) => setMessage(e.target.value)} />
      <div className="row">
        <button className="btn p" disabled={sign.isPending} onClick={() => sign.signMessage({ message })}>
          {sign.isPending ? t.signing : t.signBtn}
        </button>
      </div>
      {sign.data && (
        <>
          <span className="lbl">{t.signature}</span>
          <div className="mono">{sign.data}</div>
          <span className="lbl">{t.recovered}</span>
          <div className="mono">{recovered}</div>
          <span className="ok">✓ {t.valid}</span>
        </>
      )}
      {sign.error && <span className="err">{sign.error.message}</span>}
    </section>
  )
}

function EnsCard({ lang }: { lang: Lang }) {
  const t = dict[lang]
  const config = useConfig()
  const [name, setName] = useState('jesse.base.eth')
  const [res, setRes] = useState<{ name: string; address: Address | null } | { error: string }>()
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    try {
      setRes({ name, address: await getEnsAddress(config, { name, chainId: 1 }) })
    } catch (e) {
      setRes({ error: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => void run(), [])
  return (
    <section className="card">
      <h3>{t.ens}</h3>
      <span className="lbl">{t.ensSub}</span>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && run()} />
        <button className="btn" disabled={busy} onClick={run}>
          {t.resolve}
        </button>
      </div>
      {res &&
        ('error' in res ? (
          <span className="err">{res.error}</span>
        ) : (
          <div className="mono">
            {res.name} → {res.address ?? t.notFound}
          </div>
        ))}
    </section>
  )
}

function MoreCard({ lang }: { lang: Lang }) {
  const t = dict[lang]
  const account = useAccount()
  const typed = useSignTypedData()
  const siwe = useSignIn()
  return (
    <section className="card">
      <h3>{t.more}</h3>
      <div className="row">
        <button
          className="btn"
          onClick={() =>
            typed.signTypedData({
              domain: { name: 'qora', version: '1', chainId: account.chainId },
              types: {
                Greeting: [
                  { name: 'text', type: 'string' },
                  { name: 'from', type: 'address' },
                ],
              },
              primaryType: 'Greeting',
              message: { text: 'gm', from: account.address },
            })
          }
        >
          {t.typed}
        </button>
        <button className="btn" onClick={() => siwe.signIn({ statement: 'Sign in to the qora demo' })}>
          {t.siwe}
        </button>
      </div>
      {typed.data && <div className="mono">{typed.data}</div>}
      {siwe.data && <span className="ok">✓ {t.siweOk}</span>}
      {(typed.error || siwe.error) && <span className="err">{(typed.error ?? siwe.error)!.message}</span>}
    </section>
  )
}
