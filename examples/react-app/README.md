# qora demo (React + Vite)

```bash
pnpm install && pnpm build
# WalletConnect QR (real pairing): pass your Reown project id through the environment, never commit it
VITE_REOWN_PROJECT_ID=… pnpm --filter qora-example-react dev        # or put it in examples/react-app/.env (gitignored)
```

URL params:

- `?theme=light|dark` sets the theme.
- `?lang=en|bn` sets the language.
- `?as=0x…` sets the read-only account the mock wallet impersonates.

The mock wallet is only used by the harness, not by the app.

To run the headless-Chrome harness, keep the dev server running and run:

```bash
node scripts/screenshots.mjs http://127.0.0.1:5173/ /tmp/shots
```

The harness:

- injects an EIP-6963 mock wallet (`e2e/mock-wallet.ts`);
- walks through every state: modal light/dark, wallet list, WalletConnect QR (decoded back with jsQR), connecting, connected, network switch, personal_sign, mobile, Bangla;
- refuses to save a screenshot if the project id appears on the page.
