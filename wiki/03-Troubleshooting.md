# Troubleshooting

## Failure modes

| Symptom | Cause | Action |
|---|---|---|
| `Нужен .NET SDK X (из global.json)` | pinned SDK is not on PATH | pass `--dotnet <exe>` or set `CSHARP_REVIEW_DOTNET` |
| `error NU1008` | Central Package Management conflict | the helper writes `PackageVersion`; check `Directory.Packages.props` |
| `CS1501`/`CS0246`/`CS1739` after step 3 | an auto-fix removed or renamed a member or parameter | the helper restores the snapshot; exclude the rule via `--exclude-diagnostics`; naming rules are suppressed by the defensive net |
| compiler warnings do not stop the pipeline | the gate fails on errors only by design | read them in the report section; pass `--warn-as-error` for a strict gate |
| tests fail after auto-fixes | a fix changed behaviour (rename, reflection) | rerun with `--no-autofix` or exclude the rule; inspect `auto-fixes.patch` |
| `dotnet format whitespace` exit 2 | whitespace differences exist | the helper applies formatting and verifies again; manually run `dotnet format whitespace` |
| `Unable to fix SA1601. Code fix ... doesn't support Fix All` | StyleCop limitation | the rule stays a manual finding |
| `Value cannot be null (Parameter 'path1')` on restore | `APPDATA`/`LOCALAPPDATA` missing in the session | the helper sets them; for manual runs export the variables |
| no standard tests detected | the project uses a custom test runner | pass `--test-cmd "..."` |
| exit `2` | usage or environment error | read stderr; nothing was analysed |

## Worked example: MD.Viewer.Windows 1.10.0

Target: a WinForms project on .NET 11 RC / C# 15 preview with a zero-NuGet-dependencies rule
and a custom test runner (`mdview-tests.exe`, 602 checks).

```bash
multitool-node --skill csharp-code-review csharp-review.cjs "C:/GIT/MD.Viewer.Windows.git/MD.Viewer.Windows" \
  --dotnet "C:/GIT/_tools/dotnet11/dotnet.exe" \
  --out "C:/GIT/MD.Viewer.Windows.git/.csharp-review" \
  --test-cmd "pwsh -NoProfile -File build/build.ps1 -Task test"
```

Conventions found: underscore fields (479 vs 105), no `this.` (1 of 183 files), no file headers,
file-scoped namespaces (182 of 183 files), multiple types per file (65 of 183),
`GenerateDocumentationFile=false`. The helper suppressed `SA1101`, `SA1309`, `SA1633`,
`SA1200`, `SA1402`, `SA1649`, `SA0001`, `SA1600`-`SA1651` in the working copy.

Measured results (Release):

| Run | Auto-fixes | Security | Reliability/perf | Style | Tests |
|---|---|---|---|---|---|
| Raw, no suppressions | 183 files changed, build broken (`S1172` -> 2x`CS1501`), tests 601/602 (`SA1309` rename) | — | — | 13 519 diagnostics | 601/602 |
| Copy mode, conventions + `S1172` excluded | 3373 -> 946 (-2427), 143 files | 56 | 137 | 753 | 602/602 |
| Live `--in-place` on a detached worktree | 3373 -> 775, 143 files | 56 | 137 | 582 | 602/602 |

Security findings on that project: `S6444` (38, regex without timeout), `S2245` (8, weak PRNG),
`S5332` (8, cleartext http), `S4036` (2, command with a relative path).
Reliability and performance: `SYSLIB1045` 36, `CA1859` 30, `CA1861` 18, `CA1822` 17,
`CA1806` 15, `SYSLIB1054` 13.

After the `--in-place` run the original `.editorconfig` was restored (0 diff lines) and the main
worktree stayed clean. Counters may differ slightly between runs because `dotnet format` applies
FixAll in a nondeterministic order.

## CI example

```yaml
- name: Restore
  run: dotnet restore
- name: Build (compiler errors)
  run: dotnet build --no-restore --no-incremental -p:RunAnalyzers=false
- name: Auto-fix style analyzers
  run: dotnet format analyzers --no-restore --exclude-diagnostics S1172
- name: Security scan
  run: dotnet build --no-restore --no-incremental -p:RunAnalyzers=true -p:CSharpReviewSarifDir=artifacts/sarif
- name: Verify formatting (last)
  run: dotnet format whitespace --verify-no-changes --no-restore
- name: Test
  run: dotnet test --no-build
```

## Next

- [Pipeline](01-Pipeline.md)
- [Configuration](02-Configuration.md)
