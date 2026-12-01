# @qora/registry

Wallet metadata (`id`, `name`, `rdns`, mobile deep links, download links, supported namespaces) as static JSON (`@qora/registry/wallets.json`), plus `loadRegistry(url)` to merge a remotely hosted list so new wallets can be added without a release.

Deep links are best‑effort and should be verified per wallet before production.
