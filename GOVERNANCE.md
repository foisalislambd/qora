# Governance

## Roles

- **Maintainer**: [@foisalislambd](https://github.com/foisalislambd) owns the project, reviews and merges pull requests, cuts releases and has final say on direction. Code owners are listed in [.github/CODEOWNERS](.github/CODEOWNERS).
- **Contributors**: anyone who opens an issue, a discussion or a pull request. Contributors who land significant work are listed in [AUTHORS.md](AUTHORS.md).
- **Committers**: regular contributors may be given write access by the maintainer. Committers review pull requests and may merge changes in areas they know well; they still follow the rules below.

## Decisions

- Day-to-day changes are made through pull requests. A pull request needs green CI and an approving review from a code owner or committer.
- Larger changes (new packages, new runtime dependencies, breaking API changes, protocol behaviour) start as an issue labelled `rfc` so others can comment before code is written. The maintainer decides after discussion, aiming for consensus.
- The project rules in [CONTRIBUTING.md](CONTRIBUTING.md) (no new runtime dependencies without discussion, no hand-rolled cryptography, size budgets) can only be changed through that RFC process.

## Releases

Releases are versioned with [changesets](https://github.com/changesets/changesets) and follow semver. While qora is `0.x`, minor versions may contain breaking changes; they are called out in the changelog. Only the maintainer publishes packages.

## Security

Vulnerabilities are handled privately as described in [SECURITY.md](SECURITY.md).

## Conduct

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md). The maintainer enforces it.

## Changes to this document

Changes to governance are proposed by pull request and need the maintainer's approval.
