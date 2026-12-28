# Pipeline

The seven steps run in a fixed order. Each next step sees code already cleaned by the
previous one, so the count of findings goes down from run to run.

| # | Step | Command | Purpose |
|---|---|---|---|
| 1 | Restore | `dotnet restore` | dependencies for build and analyzers |
| 2 | Compiler gate | `dotnet build --no-incremental -p:RunAnalyzers=false` | CSxxxx compiler errors stop the pipeline; warnings are reported (`--warn-as-error` makes them fatal) |
| 3 | Auto-fixes | `dotnet format analyzers --no-restore --exclude-diagnostics S1172` | StyleCop/Roslynator mechanical fixes |
| 4 | Security | SARIF from `dotnet build -p:CSharpReviewSarifDir=...` | SonarAnalyzer.CSharp + CA security rules |
| 5 | Reliability and performance | the same SARIF | CAxxxx and SYSLIB rules |
| 6 | Formatting | `dotnet format whitespace --verify-no-changes --no-restore` | whitespace only, applied last |
| 7 | Tests | `--test-cmd` or `dotnet test --no-build` | final verification on fixed code |

## Why this order

- Analyzers work on Roslyn's semantic model; until the compiler gate is green, analysis is
  meaningless. `RunAnalyzers=false` keeps step 2 free of style warnings; the gate fails on
  compiler errors only, warnings are listed in the report, and `--warn-as-error` turns them
  into failures when a project wants that.
- Auto-fixes go before the semantic scans: StyleCop and Roslynator remove naming, layout and
  simplification noise, which would otherwise reappear as duplicates in steps 4 and 5.
- Security and reliability findings need human review and a stable, renamed codebase.
- Formatting is last: it changes only whitespace and line breaks, so it cannot affect earlier
  results; running it earlier would force reformatting after every auto-fix.
- Tests run on the final tree.

## What the helper does around the steps

- **Convention detection** — before step 1 the helper samples up to 400 `.cs` files and
  suppresses StyleCop rules that contradict the project style in the working copy:
  `SA1101` (no `this.`), `SA1309` (underscore fields), `SA1300`/`SA1306`/`SA1307`/`SA1310`
  (legacy lower-case or mixed-case names), `SA1633` (no file headers), `SA1200` (file-scoped
  namespaces), `SA1402`/`SA1649` (multiple types per file), `SA0001` + `SA1600`-`SA1651`
  (XML documentation disabled). After the first SARIF scan a defensive net also suppresses any
  naming rule actually found (`SA1300`, `SA1306`, `SA1307`, `SA1309`, `SA1310`, `SA1313`,
  `SA1315`): their auto-fixes rename members and break callers, named arguments and reflection.
- **Project discovery** — when the root has no `.sln`/`.slnx`, the helper searches nested
  solutions and projects up to five levels deep (preferring a test project, which builds the
  main one through `ProjectReference`). `dotnet format` runs per referenced project in the copy,
  because formatting a single project does not touch the projects it references.
- **Safe auto-fixes** — `S1172` is excluded by default: its FixAll removes the parameter from
  the declaration but leaves call sites untouched, which breaks the build with `CS1501`.
- **Compiler gate after fixes** — if the build breaks, the helper restores the snapshot,
  optionally retries without `S1172`, and otherwise rolls the fixes back and says so in the
  report.
- **Whitespace** — `--verify-no-changes` first; if differences exist, the helper applies
  `dotnet format whitespace` and verifies again.
- **Tests** — standard test projects are detected (`Microsoft.NET.Test.Sdk`, xunit, NUnit,
  MSTest) and run with `dotnet test --no-build`; any other runner goes through `--test-cmd`.
- **Patch** — the helper writes `auto-fixes.patch` comparing the snapshot with the result
  (automatic fixes plus formatting).

## Exit codes

| Code | Meaning |
|---|---|
| `0` | pipeline completed; remaining findings are in the report |
| `1` | restore, compiler gate or tests failed |
| `2` | usage or environment error (bad path, no dotnet/SDK, unknown option) |

## Next

- [Configuration](02-Configuration.md)
- [Troubleshooting](03-Troubleshooting.md)
