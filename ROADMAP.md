# Roadmap

qora is pre-1.0 and **not yet published to npm**. This roadmap is a statement of intent, not a promise of dates. What already works is listed in [docs/STATUS.md](docs/STATUS.md). Ideas and priorities are discussed in [issues](https://github.com/foisalislambd/qora/issues); larger items go through the RFC process in [GOVERNANCE.md](GOVERNANCE.md).

## Next

- [ ] Manual verification with real mobile wallets (MetaMask, Trust, Rainbow, Uniswap, Rabby, Coinbase) scanning the example QR, documented in a compatibility table
- [ ] Manual check of Coinbase Smart Wallet against the real `keys.coinbase.com` (passkey)
- [ ] Live Verify API attestation from a registered domain
- [x] 0.1.0 published to GitHub Packages (`@foisalislambd/*`)
- [ ] Create the `@qora` npm organisation, publish 0.1.0 to npm, then configure npm Trusted Publishing so later releases ship from GitHub Actions with provenance
- [ ] Hosted documentation site with API reference generated from the TypeScript types

## Later: towards 1.0

- [ ] Third-party security audit of `@qora/walletconnect`, one-click auth and the relay
- [ ] Transaction toasts / activity view in `@qora/ui`
- [ ] Optional TanStack Query integration for `@qora/react`
- [ ] Smart accounts: tested against at least one live bundler and paymaster; session keys and passkey signers
- [ ] More embedded-wallet, swap and on-ramp adapters behind the existing interfaces
- [ ] Relay: push notifications, load and soak testing, published container image
- [ ] Solana: WalletConnect `solana:` namespace in the modal alongside the Wallet Standard
- [ ] More UI locales and an accessibility (WCAG 2.2 AA) review
- [ ] API freeze and a documented stability policy for 1.0

## Not planned

- Bundling or redistributing wallet logos (they are loaded from the WalletConnect explorer at runtime)
- Implementing cryptographic primitives ourselves
- Adding runtime dependencies beyond `@noble/*`
