# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.0.1] - 2026-12-28

### Added

- Defensive naming-rule net: after the first SARIF scan the helper suppresses the naming rules actually found (`SA1300`, `SA1306`, `SA1307`, `SA1309`, `SA1310`, `SA1313`, `SA1315`) in the working copy, re-scans the baseline and only then runs auto-fixes. Naming auto-fixes rename members and break callers, named arguments and reflection on legacy code.
- Heuristic detection of legacy naming conventions: fields with a leading underscore, underscore-containing fields, lower-case members, mixed-case fields (`SA1300`, `SA1306`, `SA1307`, `SA1309`, `SA1310`).
- Finding a nested solution or project when the root has no `.sln`/`.slnx` (up to five levels; a test project is preferred), and running `dotnet format` per referenced project in the copy.
- `--warn-as-error` opt-in flag; the compiler gate now fails on compiler errors only, CS warnings are listed in the report.
- Reference `references/conbat-profile.md`: a worked profile of a solution-less WinForms tree with legacy names, including the defects found and the remaining categories.
- `autofix.compileErrors` in the JSON report: up to 100 compiler errors produced by auto-fixes before the rollback.

### Changed

- `diagnostics.md` now lists every remaining diagnostic instead of up to eight examples per rule.
- Scratch paths are resolved with `realpath` and passed to `dotnet format` as relative targets, fixing a silent no-op on Windows short paths (`MVD~1.AMD`).

### Fixed

- Naming-rule auto-fixes breaking multi-project builds (`CS1061`) and named arguments (`CS1739`); the defensive net now suppresses those rules before fixes run.
- `dotnet format analyzers` applied to a single project left referenced projects unfixed; it now runs for every project in the copy.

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

[Unreleased]: https://github.com/paulmann/csharp-code-review/compare/v1.0.1...HEAD
[1.0.1]: https://github.com/paulmann/csharp-code-review/releases/tag/v1.0.1
[1.0.0]: https://github.com/paulmann/csharp-code-review/releases/tag/v1.0.0
