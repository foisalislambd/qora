# Security policy

## Supported versions

qora is pre-1.0. Security fixes go to the latest `0.x` release on `main`.

## Reporting a vulnerability

**Do not open a public issue.** Report it privately through GitHub: *Security → Report a vulnerability* on [foisalislambd/qora](https://github.com/foisalislambd/qora/security/advisories/new). Please include:

- the affected package or version and a minimal reproduction;
- impact (key or session exposure, signature forgery, phishing or origin spoofing, relay DoS, …).

We aim to acknowledge reports within 72 hours and to agree a disclosure timeline with you.

## Scope and design notes

- **Cryptography** comes from audited `@noble/*` libraries or WebCrypto. qora never implements primitives itself.
- **WalletConnect**:
  - Session keys are X25519 with HKDF-SHA256 and ChaCha20-Poly1305.
  - Keys live in the `storage` you provide (localStorage by default). Treat that origin as trusted.
  - Verify API results (`verifyContext`) are advisory. Wallets should warn when the result is `INVALID` or `isScam`.
- **One-click auth**: CACAO signatures are verified, with EIP-1271 supported through `eip1271Call`, and bound to the request (domain, nonce, URI, chains) before a session is created.
- **UI**: wallet-provided icons (EIP-6963) are untrusted. Only `https:` and `data:image/*` URLs are rendered, and all text is HTML-escaped.
- **Relay**:
  - Run it behind TLS.
  - Set `PROJECT_IDS`, keep `REQUIRE_AUTH` on, and protect `/metrics` with `METRICS_TOKEN`.
  - Rate limits and connection, subscription and mailbox caps are on by default.
- **Local accounts** (`privateKeyToAccount`) are for servers, tests and session keys. Never ask users for private keys in a dApp.
- **Extensions** (embedded wallets, swaps, on-ramps) delegate trust to the provider you plug in. Review that provider's security model.

Out of scope:

- vulnerabilities in third-party wallets, the WalletConnect network relay, or providers you plug in;
- issues that need a compromised device or browser extension.
