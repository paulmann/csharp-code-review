# csharp-code-review v1.0.0

A MultiTool skill that runs a fixed Roslyn analyzer pipeline over a C# codebase and returns a
review report, a patch and an exit code.

## Added

- Seven-step pipeline in a fixed order: restore, compiler gate, StyleCop/Roslynator auto-fixes,
  SonarAnalyzer security scan, .NET CA reliability and performance scan, whitespace formatting,
  tests.
- Automatic project-convention detection (underscore fields, no `this.`, file-scoped
  namespaces, multiple types per file, documentation disabled) that suppresses conflicting
  StyleCop rules (`SA1101`, `SA1309`, `SA1633`, `SA1200`, `SA1402`, `SA1649`, `SA0001`,
  `SA1600`-`SA1651`) in the working copy via `.editorconfig`.
- Safe auto-fix step: `S1172` excluded by default because its FixAll removes a parameter
  declaration without updating call sites (`CS1501`); the compiler gate is re-run after fixes
  and fixes are rolled back when the build breaks.
- Reports: `csharp-review-report.md`, `csharp-review-report.json`, `diagnostics.md`,
  `auto-fixes.patch`.
- Copy mode by default (repository untouched); `--in-place` with a snapshot and the original
  `.editorconfig` restored after the run.
- Options: `--dotnet` for a pinned SDK, `--test-cmd` for custom test runners,
  `--exclude-diagnostics`, `--suppress`, `--analysis-mode`, `--no-autofix`, `--skip-tests`,
  `--out`, `--json`.
- Reference `references/analyzers.md` with package versions (StyleCop.Analyzers 1.3.180,
  Roslynator.Analyzers 5.1.1, SonarAnalyzer.CSharp 10.38.0.16364), rule families, risky
  auto-fixes, a worked profile and a CI example.

## Verified

- 54 skill checks pass (`node tests/check.cjs`).
- Fixture smoke test passes on .NET SDK 10 (`tests/fixture`, report contains `S2245`).
- Live run on MD.Viewer.Windows 1.10.0 (183 C# files, .NET 11 RC): copy mode 3373 -> 946
  diagnostics, 143 files auto-fixed, 602/602 tests passed; `--in-place` on a detached worktree
  3373 -> 775, 602/602 tests passed, `.editorconfig` restored, main worktree clean.

## Fixed

- Markdown report rendering failed when a group section was rendered without options.
- `.git` file inside a git worktree was reported as an added file after an in-place run.

**Full changelog:** https://github.com/paulmann/csharp-code-review/blob/main/CHANGELOG.md
