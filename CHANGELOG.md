# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.0.0] - 2026-12-28

### Added

- MultiTool skill `csharp-code-review` with a fixed seven-step Roslyn pipeline: restore, compiler gate, analyzer auto-fixes, security scan, reliability and performance scan, whitespace formatting, tests.
- Security scan through SonarAnalyzer.CSharp (chosen over Puma Scan: actively maintained, 500+ rules, works with modern C#/.NET) and .NET CA security rules; reliability and performance through .NET CA/SYSLIB rules.
- Automatic convention detection: conflicting StyleCop rules (`SA1101`, `SA1309`, `SA1633`, `SA1200`, `SA1402`, `SA1649`, `SA0001`, `SA1600`-`SA1651`) are suppressed in the working copy via `.editorconfig`.
- Safe auto-fix step: `S1172` is excluded by default because its FixAll removes a parameter declaration without updating call sites (`CS1501`); after fixes the compiler gate is re-run and fixes are rolled back if the build breaks.
- Reports: `csharp-review-report.md`, `csharp-review-report.json`, `diagnostics.md` and `auto-fixes.patch`.
- Copy mode by default (the repository is untouched); `--in-place` mode with a pre-run snapshot and the original `.editorconfig` restored after the run.
- Options: `--dotnet` for a pinned SDK, `--test-cmd` for custom test runners, `--exclude-diagnostics`, `--suppress`, `--analysis-mode`, `--no-autofix`, `--skip-tests`, `--out`, `--json`.
- Reference `references/analyzers.md`: package versions, security/reliability split, risky auto-fixes, a worked profile for a real project and a CI example.

### Fixed

- Markdown report rendering failed when a group section was rendered without options.
- `.git` file inside a git worktree was reported as an added file after an in-place run.

[Unreleased]: https://github.com/paulmann/csharp-code-review/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/paulmann/csharp-code-review/releases/tag/v1.0.0
