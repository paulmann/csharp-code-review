# csharp-code-review v1.0.1

Patch release: legacy naming-rule protection, solution-less project discovery, a warnings-only
compiler gate and a second worked profile.

## Added

- Defensive naming-rule net: after the first SARIF scan, the naming rules actually found in the
  project (`SA1300`, `SA1306`, `SA1307`, `SA1309`, `SA1310`, `SA1313`, `SA1315`) are suppressed
  in the working copy, the baseline is re-scanned, and only then auto-fixes run. On legacy code
  these fixes rename members, so without the net the build breaks with `CS1061` or `CS1739`
  (named arguments).
- Heuristic detection of legacy naming conventions (`SA1300`, `SA1306`, `SA1307`, `SA1309`,
  `SA1310`): fields with a leading underscore, underscore-containing fields, lower-case members,
  mixed-case fields.
- Project discovery without a root solution: nested `.slnx`/`.sln`/`.csproj` up to five levels,
  a test project is preferred; `dotnet format` runs for every referenced project in the copy.
- `--warn-as-error` flag; by default the compiler gate fails on errors only and CS warnings are
  listed in the report.
- `references/conbat-profile.md`: worked profile of a solution-less WinForms tree with legacy
  names (defects found, remaining categories, traps).
- `autofix.compileErrors` in the JSON report (first 100 errors before rollback).

## Changed

- `diagnostics.md` lists every remaining diagnostic (previously up to eight examples per rule).
- Scratch paths are resolved with `realpath` and passed to `dotnet format` relative to the copy,
  fixing a silent no-op on Windows short paths.

## Fixed

- Naming-rule auto-fixes breaking multi-project builds and named arguments.
- `dotnet format analyzers` did not touch projects referenced by the target project.

## Verified

- 56 skill checks pass (`node tests/check.cjs`).
- Fixture smoke test passes on .NET SDK 10.
- The skill was exercised live on a real WinForms project (see `references/conbat-profile.md`).

**Full changelog:** https://github.com/paulmann/csharp-code-review/blob/main/CHANGELOG.md
