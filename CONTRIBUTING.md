# Contributing

## Before you start

- Read the repository README and the relevant wiki pages.
- For a non-trivial change, open an issue or discussion first.
- Security issues are reported privately per [SECURITY.md](SECURITY.md).

## Development

1. Fork the repository and create a feature branch from `main`.
2. Make one logical change per commit; keep the tree buildable.
3. Run the local checks: `node --check helpers/csharp-review.cjs`, `node tests/check.cjs`, and the fixture smoke test `node helpers/csharp-review.cjs tests/fixture --out .smoke --skip-tests` followed by `node tests/check-smoke.cjs .smoke/csharp-review-report.json`.
4. Update documentation, README, CHANGELOG and wiki when behaviour or options change.
5. Open a pull request describing the change and its verification.

## Commit messages

Imperative subject, one logical change, body explains *why* when it is not obvious. Include the issue reference when one exists.

## Code and documentation rules

- The helper must use Node built-ins only: no npm dependencies.
- Analyzer versions are pinned in `ANALYZERS` at the top of `helpers/csharp-review.cjs`; a version change is a separate commit with a measured note.
- No secrets, tokens, private keys or personal data.
- UTF-8 without BOM, LF line endings (`.gitattributes` enforces text normalization).
- Do not commit generated files, caches or build output.
- Keep the README honest: measured numbers, known limits, no unverified claims.

## Pull requests

A useful PR contains: what changed, why, how it was verified, and the rollback/impact. Large formatting-only diffs are discouraged because they hide the real change.
