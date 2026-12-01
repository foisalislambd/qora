export type ThemeMode = 'light' | 'dark' | 'auto'

/** All visual tokens are CSS custom properties — override any of them on :root or the element. */
export const themeVariables = {
  '--qora-font': 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans Bengali", sans-serif',
  '--qora-accent': '#5b5bf7',
  '--qora-accent-fg': '#ffffff',
  '--qora-radius': '16px',
  '--qora-radius-sm': '10px',
  '--qora-z': '2147483000',
} as const

export const css = /* css */ `
:host{all:initial;font-family:var(--qora-font,${themeVariables['--qora-font']});
--a:var(--qora-accent,#5b5bf7);--afg:var(--qora-accent-fg,#fff);--r:var(--qora-radius,16px);--rs:var(--qora-radius-sm,10px);
--bg:var(--qora-bg,#fff);--fg:var(--qora-fg,#14141a);--mu:var(--qora-muted,#6b6b7b);--bd:var(--qora-border,#ececf1);
--hv:var(--qora-hover,#f4f4f8);--ov:var(--qora-overlay,rgba(10,10,20,.45));--er:var(--qora-error,#e5484d);--ok:var(--qora-success,#30a46c)}
:host([data-theme=dark]){--bg:var(--qora-bg,#17171c);--fg:var(--qora-fg,#f3f3f7);--mu:var(--qora-muted,#9898a8);--bd:var(--qora-border,#2a2a33);--hv:var(--qora-hover,#212129);--ov:var(--qora-overlay,rgba(0,0,0,.6))}
*{box-sizing:border-box}
button{font:inherit;color:inherit;cursor:pointer;border:0;background:none}
.ov{position:fixed;inset:0;background:var(--ov);display:flex;align-items:center;justify-content:center;z-index:var(--qora-z,2147483000);animation:f .15s ease}
.md{background:var(--bg);color:var(--fg);width:min(380px,100vw);max-height:min(640px,92vh);border-radius:var(--r);box-shadow:0 20px 60px rgba(0,0,0,.25);display:flex;flex-direction:column;overflow:hidden;animation:u .2s ease}
@media (max-width:480px){.ov{align-items:flex-end}.md{width:100vw;border-radius:var(--r) var(--r) 0 0;max-height:88vh}}
.hd{display:flex;align-items:center;gap:8px;padding:16px 16px 8px}
.hd h2{flex:1;margin:0;font-size:16px;font-weight:650;text-align:center}
.ib{width:32px;height:32px;border-radius:50%;display:grid;place-items:center;color:var(--mu)}
.ib:hover{background:var(--hv)} .sp{width:32px}
.bd{padding:8px 16px 16px;overflow:auto}
.sr{width:100%;padding:10px 12px;border-radius:var(--rs);border:1px solid var(--bd);background:transparent;color:var(--fg);font:inherit;margin-bottom:8px;outline:none}
.sr:focus{border-color:var(--a)}
.wl{display:flex;flex-direction:column;gap:4px}
.w{display:flex;align-items:center;gap:12px;padding:10px;border-radius:var(--rs);text-align:left;width:100%}
.w:hover,.w:focus-visible{background:var(--hv);outline:none}
.w .n{flex:1;font-weight:550;font-size:15px}
.ic{width:36px;height:36px;border-radius:10px;flex:none;object-fit:cover;display:grid;place-items:center;color:#fff;font-weight:700;font-size:15px;overflow:hidden}
.ic img{width:100%;height:100%}
.tg{font-size:11px;font-weight:600;padding:3px 8px;border-radius:99px;background:var(--hv);color:var(--mu)}
.tg.g{color:var(--ok)}
.c{display:flex;flex-direction:column;align-items:center;gap:14px;text-align:center;padding:8px 0}
.qr{width:100%;max-width:300px;aspect-ratio:1;padding:12px;border-radius:var(--r);background:#fff;color:#000;border:1px solid var(--bd)}
.qr svg{width:100%;height:100%;display:block}
.sk{width:100%;height:100%;border-radius:8px;background:linear-gradient(90deg,#eee,#f8f8f8,#eee);background-size:200% 100%;animation:s 1.2s infinite}
.mu{color:var(--mu);font-size:14px;margin:0}
.er{color:var(--er)}
.bt{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:10px 16px;border-radius:var(--rs);background:var(--hv);font-weight:600;font-size:14px}
.bt.p{background:var(--a);color:var(--afg)}
.bt:hover{filter:brightness(.97)}
.row{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}
.big{width:72px;height:72px;border-radius:20px;font-size:28px}
.bw{position:relative;display:inline-block}
.ring{position:absolute;inset:-6px;border-radius:24px;border:3px solid transparent;border-top-color:var(--a);animation:r 1s linear infinite}
.av{width:72px;height:72px;border-radius:50%;object-fit:cover}
.addr{font-size:18px;font-weight:700}
.bal{font-size:14px;color:var(--mu)}
.ch{display:flex;align-items:center;gap:10px;width:100%;padding:10px;border-radius:var(--rs)}
.ch:hover{background:var(--hv)} .ch.on{outline:2px solid var(--a)}
.dot{width:8px;height:8px;border-radius:50%;background:var(--ok)}
.foot{padding:10px 16px 14px;border-top:1px solid var(--bd);font-size:12px;color:var(--mu);text-align:center}
.foot a{color:inherit}
@keyframes f{from{opacity:0}} @keyframes u{from{transform:translateY(12px);opacity:0}}
@keyframes r{to{transform:rotate(360deg)}} @keyframes s{to{background-position:-200% 0}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}
`

export const buttonCss = /* css */ `
:host{display:inline-block;font-family:var(--qora-font,${themeVariables['--qora-font']});--a:var(--qora-accent,#5b5bf7);--afg:var(--qora-accent-fg,#fff);
--bg:var(--qora-bg,#fff);--fg:var(--qora-fg,#14141a);--bd:var(--qora-border,#ececf1);--mu:var(--qora-muted,#6b6b7b)}
:host([data-theme=dark]){--bg:var(--qora-bg,#17171c);--fg:var(--qora-fg,#f3f3f7);--bd:var(--qora-border,#2a2a33);--mu:var(--qora-muted,#9898a8)}
button{font:inherit;cursor:pointer;border:0;display:inline-flex;align-items:center;gap:8px;border-radius:var(--qora-radius-sm,10px);padding:9px 14px;font-weight:650;font-size:14px}
.cn{background:var(--a);color:var(--afg)}
.ac{background:var(--bg);color:var(--fg);border:1px solid var(--bd)}
.nw{background:var(--bg);color:var(--fg);border:1px solid var(--bd);padding:9px 10px}
.wr{background:#e5484d;color:#fff}
.bl{color:var(--mu);font-weight:550}
.av{width:22px;height:22px;border-radius:50%;object-fit:cover}
.g{display:inline-flex;gap:6px}
`
