# Configuration

The helper accepts one path to a solution directory, `.sln`/`.slnx` or `.csproj`, and a set of
options. Defaults are chosen for a safe first run.

## Options

| Option | Default | Effect |
|---|---|---|
| `--out <dir>` | `<project>/.csharp-review` | report directory |
| `--configuration <c>` | `Release` | build configuration |
| `--dotnet <exe>` | PATH / `DOTNET_ROOT` / `CSHARP_REVIEW_DOTNET` | dotnet executable, respecting `global.json` |
| `--in-place` | off | work in the project itself (auto-fixes modify files) |
| `--keep-copy` | off | keep the temporary copy after the run |
| `--no-autofix` | off | skip step 3 (report only) |
| `--exclude-diagnostics <ids>` | `S1172` | rules excluded from auto-fixes |
| `--suppress <ids>` | empty | rules suppressed in the working copy via `.editorconfig` |
| `--no-detect-style` | off | disable automatic convention suppression |
| `--warn-as-error` | off | treat compiler warnings as errors at the gate (default: errors only) |
| `--analysis-mode <m>` | project value | .NET CA analysis mode (`Default`, `Recommended`, `All`) |
| `--test-cmd <cmd>` | detected | custom test command run in the project directory |
| `--skip-tests` | off | skip step 7 |
| `--timeout-min <N>` | `45` | timeout per command |
| `--json` | off | print the full JSON report to stdout |

## How analyzers are attached

The helper never edits the project `csproj`. It writes a wrapper `Directory.Build.props` in the
scratch directory and passes it through the `DirectoryBuildPropsPath` environment variable.
The wrapper imports the project's own `Directory.Build.props` and adds three pinned packages:

| Package | Version |
|---|---|
| StyleCop.Analyzers | 1.3.180 |
| Roslynator.Analyzers | 5.1.1 |
| SonarAnalyzer.CSharp | 10.38.0.16364 |

With Central Package Management (`Directory.Packages.props`, `ManagePackageVersionsCentrally`)
the wrapper emits `PackageVersion` plus a versionless `PackageReference`. A project with a
"zero NuGet dependencies" rule is therefore analysed in copy mode without changing its files.

## Convention detection

Before the first step the helper samples up to 400 `.cs` files and adds a `[*.cs]` block to the
working copy's `.editorconfig` (`dotnet_diagnostic.<ID>.severity = none`):

| Rule | Suppressed when |
|---|---|
| `SA1101` | `this.` appears in fewer than 15% of files |
| `SA1309` | there are fields with a leading `_` (renaming breaks reflection) |
| `SA1310` | 5 or more fields contain an underscore |
| `SA1300` | 5 or more methods or properties start with a lower-case letter |
| `SA1306`, `SA1307` | fields of both cases exist (5 or more of each) |
| `SA1633` | fewer than 15% of files start with a copyright header |
| `SA1200` | more than 30% of files use file-scoped namespaces |
| `SA1402`, `SA1649` | more than 15% of files declare two or more types |
| `SA0001`, `SA1600`-`SA1651` | `GenerateDocumentationFile` is not enabled |

After the first SARIF scan the helper checks whether naming rules
(`SA1300`, `SA1306`, `SA1307`, `SA1309`, `SA1310`, `SA1313`, `SA1315`) are still reported:
if so, it adds them to the working copy `.editorconfig`, re-scans the baseline and only then
runs auto-fixes. This defensive net catches legacy names the heuristics missed (for example
`SA1313` on a parameter used as a named argument elsewhere).

In `--in-place` mode the original `.editorconfig` is restored after the run. Use
`--no-detect-style` to disable the detection or `--suppress SA1201,SA1202` to add rules.

## Choosing exclusions for auto-fixes

`--exclude-diagnostics` removes a rule from step 3 only; the rule still appears in the report.
Known cases, measured on a real WinForms project:

| Rule | Why exclude |
|---|---|
| `S1172` | FixAll removes the parameter declaration but not call sites (`CS1501`) — excluded by default |
| `SA1309` | renames `_view` to `view`, which breaks reflection-based tests (`GetField("_view")`) — better to suppress by convention |
| `SA1300`, `SA1306`, `SA1307`, `SA1310`, `SA1313`, `SA1315` | rename members or parameters; breaks callers in other projects, named arguments (`CS1739`) and reflection — suppressed by the bulletproof net, do not re-enable on legacy code |
| `SA1201`, `SA1202`, `SA1204` | ordering rules; FixAll is often unsupported (`Unable to fix`) and they stay manual |

## JSON report

`csharp-review-report.json` contains: `generatedAt`, `projectName`, `target`, `workingDir`,
`mode`, `configuration`, `dotnet`, `steps`, `suppressed`, `compiler`, `autofix`, `formatting`,
`tests`, `counts`, `groups` (security, reliability, style), `diagnostics`, `changedFiles`,
`artifacts`. Every diagnostic carries `file`, `line`, `col`, `ruleId`, `severity`, `message`,
`category`, `tags`, `family`, `helpUri`.

## Next

- [Pipeline](01-Pipeline.md)
- [Troubleshooting](03-Troubleshooting.md)
