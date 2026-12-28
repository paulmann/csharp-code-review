# csharp-code-review

MultiTool skill that runs a fixed Roslyn analyzer pipeline over a C# codebase — compiler gate, StyleCop/Roslynator auto-fixes, SonarAnalyzer security scan, .NET CA reliability checks, whitespace formatting and tests — and returns a review report, a patch and an exit code.

[![CI](https://github.com/paulmann/csharp-code-review/actions/workflows/ci.yml/badge.svg)](https://github.com/paulmann/csharp-code-review/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/paulmann/csharp-code-review?label=release&sort=semver)](https://github.com/paulmann/csharp-code-review/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node 22+](https://img.shields.io/badge/node-22%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Skill checks](https://img.shields.io/badge/skill%20checks-56%20passing-brightgreen)](tests/check.cjs)

<img src="https://github.com/paulmann/csharp-code-review/raw/main/assets/social-preview.png" alt="csharp-code-review - Roslyn analyzer pipeline for C# projects" width="100%">

[**Wiki**](https://github.com/paulmann/csharp-code-review/wiki) · [**Releases**](https://github.com/paulmann/csharp-code-review/releases) · [**Changelog**](CHANGELOG.md) · [**Issues**](https://github.com/paulmann/csharp-code-review/issues) · [**Security**](SECURITY.md) · [**For agents**](AGENTS.md) · [**Русский**](README.ru.md)

C# linters run ad hoc produce noise: StyleCop fires on naming conventions a project never used, `dotnet format` rewrites the same files twice, and a security analysis runs on code that does not even compile. This skill pins one order — compiler first, auto-fixes second, semantic analyzers after them, formatting last, tests on the final code — so every next step sees clean code and the next run shows fewer findings.

> **Documentation status.** Counts in this README were measured from the published tree on 2026-12-28 (version 1.0.1). Long guides live in the [Wiki](https://github.com/paulmann/csharp-code-review/wiki); analyzer details, risky auto-fixes and worked real-project profiles are in [`references/analyzers.md`](references/analyzers.md) and [`references/conbat-profile.md`](references/conbat-profile.md).

---

## Contents

- [What this is and why](#what-this-is-and-why)
- [The pipeline](#the-pipeline)
- [Use cases](#use-cases)
- [Capabilities](#capabilities)
- [By the numbers](#by-the-numbers)
- [How it works](#how-it-works)
- [Installation](#installation)
- [Usage](#usage)
- [Configuration](#configuration)
- [Command line](#command-line)
- [Reliability and limits](#reliability-and-limits)
- [Security](#security)
- [Requirements and compatibility](#requirements-and-compatibility)
- [Documentation](#documentation)
- [Development](#development)
- [FAQ](#faq)
- [Contributing](#contributing)
- [Help the project](#help-the-project)
- [License](#license)

---

## What this is and why

The skill runs seven steps in a fixed order and writes a review report:

1. `dotnet restore`;
2. `dotnet build --no-incremental -p:RunAnalyzers=false` — compiler gate by errors (CSxxxx); warnings go to the report, `--warn-as-error` makes them fatal;
3. `dotnet format analyzers --no-restore --exclude-diagnostics S1172` — StyleCop and Roslynator auto-fixes;
4. SARIF scan — SonarAnalyzer.CSharp security rules (vulnerabilities and security hotspots) plus .NET CA security rules;
5. the same SARIF — .NET CA and SYSLIB reliability and performance rules;
6. `dotnet format whitespace --verify-no-changes --no-restore` — formatting, applied last;
7. tests — `--test-cmd` for custom runners or `dotnet test --no-build`.

Why this order: analyzers work on Roslyn's semantic model, so a non-compiling tree makes them useless. Auto-fixes remove mechanical noise (naming, layout, simplifications) before semantic analyzers run, otherwise that noise resurfaces as duplicates. Security and reliability findings are reviewed by a human on already renamed code. Formatting goes last because auto-fixes would otherwise force reformatting. Tests run on the final tree.

The skill is designed for real codebases, not greenfield projects:

- it detects project conventions (underscore fields, legacy lower-case members, file-scoped namespaces, multiple types per file, documentation disabled) and suppresses the conflicting StyleCop rules in the working copy; after the first SARIF scan a defensive net suppresses naming rules actually found (`SA1300`, `SA1306`, `SA1307`, `SA1309`, `SA1310`, `SA1313`, `SA1315`);
- it finds a nested solution or project when there is no `.sln` in the root (nested test projects are preferred) and runs `dotnet format` per project in the copy;
- it excludes `S1172` from auto-fixes by default: its FixAll removes a parameter declaration but leaves callers untouched (`CS1501`), verified on a real project;
- after auto-fixes it re-runs the compiler gate and rolls the fixes back if the build breaks;
- by default it works in a temporary copy — the repository stays untouched; `--in-place` is opt-in.

## The pipeline

| Step | Command | Purpose |
|---|---|---|
| 1. Restore | `dotnet restore` | dependencies for build and analyzers |
| 2. Compiler gate | `dotnet build --no-incremental -p:RunAnalyzers=false` | CSxxxx compiler errors stop the pipeline; warnings are reported (`--warn-as-error` makes them fatal) |
| 3. Auto-fixes | `dotnet format analyzers --no-restore --exclude-diagnostics S1172` | StyleCop/Roslynator mechanical fixes |
| 4. Security | SARIF from `dotnet build -p:CSharpReviewSarifDir=...` | SonarAnalyzer.CSharp + CA security rules |
| 5. Reliability and performance | the same SARIF | CAxxxx and SYSLIB rules |
| 6. Formatting | `dotnet format whitespace --verify-no-changes --no-restore` | whitespace only, applied last |
| 7. Tests | `--test-cmd` or `dotnet test --no-build` | final verification on fixed code |

## Use cases

| You are doing | Use | What comes back |
|---|---|---|
| Reviewing a C# repository before a release | default copy run | report with security, reliability and style sections |
| Checking a pull request against project conventions | copy run with `--out` | `diagnostics.md` with `file:line:rule` and a patch |
| Applying mechanical StyleCop/Roslynator fixes | copy run, inspect `auto-fixes.patch`, then `--in-place` | changed files + green compiler gate and tests |
| Auditing legacy code with many warnings | copy run, then `--suppress` / `--exclude-diagnostics` | separation of real findings from convention noise |
| Continuous integration | helper exit codes and JSON report | `0` pipeline completed, `1` failed gate, `2` usage error |

## Capabilities

| Capability | Detail |
|---|---|
| Analyzers | StyleCop.Analyzers 1.3.180, Roslynator.Analyzers 5.1.1, SonarAnalyzer.CSharp 10.38.0.16364, .NET CA/SYSLIB (SDK) |
| Auto-fixes | `dotnet format analyzers`, with known-broken FixAll rules excluded (`S1172` by default) |
| Convention detection | `.editorconfig` overrides in the working copy (`SA1101`, `SA1309`, `SA1633`, `SA1200`, `SA1402`, `SA1649`, `SA0001`, `SA1600`-`SA1651`); naming rules `SA1300`, `SA1306`, `SA1307`, `SA1309`, `SA1310`, `SA1313`, `SA1315` are suppressed by heuristic and by a defensive net after the first SARIF scan |
| Project discovery | nested `.slnx`/`.sln`/`.csproj` up to 5 levels deep when the root has none; a test project is preferred; `dotnet format` runs per referenced project |
| Rollback | snapshot before fixes; compiler gate re-run; rollback on failure |
| Reports | `csharp-review-report.md`, `csharp-review-report.json`, `diagnostics.md`, `auto-fixes.patch` |
| Modes | copy by default, `--in-place` opt-in, `--no-autofix`, `--skip-tests` |
| SDK handling | `global.json` aware, `--dotnet <exe>` or `CSHARP_REVIEW_DOTNET` for pinned SDKs |
| Tests | standard `dotnet test` detection or `--test-cmd` for custom runners |

## By the numbers

Measured from the published tree on 2026-12-28 (version 1.0.1):

| Surface | Count | Measured from |
|---|---|---|
| Skill files | 4 | `SKILL.md`, `helpers/csharp-review.cjs`, `references/analyzers.md`, `references/conbat-profile.md` |
| Helper lines | 1446 | `helpers/csharp-review.cjs` |
| Pipeline steps | 7 | `SKILL.md` |
| Pinned analyzer packages | 3 | `ANALYZERS` in helper, `--version` |
| Skill checks | 56 | `node tests/check.cjs` |
| Runtime dependencies | 0 | `require()` calls in helper (Node built-ins only) |
| Wiki pages | 4 | `wiki/wiki.json` |

## How it works

```mermaid
flowchart LR
    A[project] --> B[temp copy]
    B --> C[restore]
    C --> D[compiler gate]
    D --> E[dotnet format analyzers]
    E --> F[compiler gate + rollback]
    F --> G[SARIF scan]
    G --> H[dotnet format whitespace]
    H --> I[tests]
    I --> J[report.md + report.json + patch]
```

| Component | Responsibility |
|---|---|
| `SKILL.md` | MultiTool skill description, order rationale, configuration rules |
| `helpers/csharp-review.cjs` | pipeline orchestrator (Node built-ins only) |
| `references/analyzers.md` | package versions, rule families, risky auto-fixes, worked profile, CI example |
| `references/conbat-profile.md` | second worked profile: a solution-less WinForms tree with legacy names |
| `tests/check.cjs` | static checks of the skill tree (56 checks) |
| `tests/fixture/` + `tests/check-smoke.cjs` | small .NET 10 project and report assertions for the CI smoke job |

## Installation

Requirements: MultiTool (provides `multitool-node`) and a .NET SDK compatible with the target project (8, 10 or 11 tested; `--dotnet` selects a pinned one).

Quick start — global skill:

```bash
mkdir -p ~/.config/gigatool/skills
unzip -q csharp-code-review-1.0.1.zip -d ~/.config/gigatool/skills/
# → ~/.config/gigatool/skills/csharp-code-review/SKILL.md
```

From a clone:

```bash
git clone --depth 1 https://github.com/paulmann/csharp-code-review.git
cp -r csharp-code-review ~/.config/gigatool/skills/csharp-code-review
```

Windows (PowerShell 7):

```powershell
Expand-Archive .\csharp-code-review-1.0.1.zip "$HOME\.config\gigatool\skills" -Force
```

Per-project skill: copy the same folder to `<project>/.opencode/skills/csharp-code-review/`.
Uninstall: remove `~/.config/gigatool/skills/csharp-code-review/`.

## Usage

```bash
# Report on a project (copy mode: the repository is not modified)
multitool-node --skill csharp-code-review csharp-review.cjs /path/to/repo --out /tmp/review

# Pinned SDK and custom test runner
multitool-node --skill csharp-code-review csharp-review.cjs /path/to/repo \
  --dotnet /path/to/dotnet.exe \
  --test-cmd "pwsh -NoProfile -File build/build.ps1 -Task test" \
  --out /tmp/review

# Apply auto-fixes into the project (only on explicit request)
multitool-node --skill csharp-code-review csharp-review.cjs /path/to/repo --in-place --out /tmp/review
```

Read `csharp-review-report.md` first: it lists the step table, the summary and three sections — security, reliability and performance, remaining style and code smells. `csharp-review-report.json` has every diagnostic as structured data.

## Configuration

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

## Command line

```text
csharp-review — pipeline (Roslyn / StyleCop / Roslynator / SonarAnalyzer / dotnet format)
  multitool-node --skill csharp-code-review csharp-review.cjs <path> [options]
  --help, --version, --out, --configuration, --dotnet, --in-place, --keep-copy,
  --no-autofix, --exclude-diagnostics, --suppress, --no-detect-style, --warn-as-error,
  --analysis-mode, --test-cmd, --skip-tests, --timeout-min, --json
```

Exit codes: `0` pipeline completed (findings remain in the report); `1` restore, compiler gate or tests failed; `2` usage or environment error.

## Reliability and limits

| Situation | Behaviour |
|---|---|
| Compiler gate fails | pipeline stops after step 2 and reports compiler errors; CS warnings are listed separately and do not block the run |
| Auto-fixes break the build | fixes are restored from the snapshot; retried once without `S1172`; otherwise rolled back and reported |
| Tests fail after auto-fixes | exit `1`; the report names the failure and points to `auto-fixes.patch` |
| SDK pinned in `global.json` is missing | exit `2` with the list of visible SDKs and a hint to pass `--dotnet` |
| No standard test projects | step 7 is skipped with a note; pass `--test-cmd` |
| Project has no NuGet dependencies | copy mode only; analyzers are injected through `DirectoryBuildPropsPath` and never enter `csproj` |
| Central Package Management | `PackageVersion` entries are written instead of `Version` on `PackageReference` |

Limits: diagnostics counts can vary slightly between runs because `dotnet format` applies FixAll in a nondeterministic order; the skill analyses one solution or project per run; custom test runners need `--test-cmd`; auto-fix quality is bounded by the analyzers' code fixes (rules without a fix remain in the report).

## Security

- The helper sends no source code over the network; only `dotnet restore` downloads the pinned analyzer packages from NuGet.
- Reports contain file paths, line numbers and diagnostic messages — no environment variables, tokens or credentials.
- The default copy mode never writes to the analysed repository; `--in-place` restores `.editorconfig` after the run.
- Report vulnerabilities privately per [SECURITY.md](SECURITY.md).

## Requirements and compatibility

| Item | Value |
|---|---|
| OS | Windows 10/11, Linux, macOS (Node helper; test command shell semantics are platform-specific) |
| Runtime | Node 22+ (bundled with MultiTool via `multitool-node`) |
| .NET SDK | any SDK matching the project `global.json`; tested with 10.0.405 and 11.0.100-rc.3 |
| Analyzer packages | StyleCop.Analyzers 1.3.180, Roslynator.Analyzers 5.1.1, SonarAnalyzer.CSharp 10.38.0.16364 |
| Runtime dependencies | none (Node built-ins only) |

## Documentation

| Document | Contents |
|---|---|
| [Wiki](https://github.com/paulmann/csharp-code-review/wiki) | pipeline, configuration, worked example, troubleshooting |
| [`SKILL.md`](SKILL.md) | the skill contract used by MultiTool |
| [`references/analyzers.md`](references/analyzers.md) | package versions, rule families, risky auto-fixes, CI example |
| [`references/conbat-profile.md`](references/conbat-profile.md) | worked profile: nested projects without a root solution, legacy naming rules |
| [`AGENTS.md`](AGENTS.md) | agent protocol: download, install, verify, use non-interactively |
| [`CHANGELOG.md`](CHANGELOG.md) | release history |

## Development

```bash
node --check helpers/csharp-review.cjs
node tests/check.cjs
node helpers/csharp-review.cjs tests/fixture --out .smoke --skip-tests
node tests/check-smoke.cjs .smoke/csharp-review-report.json
```

CI runs the static checks on Node 22 and 24, and the fixture smoke test on .NET SDK 10.

## FAQ

**Why SonarAnalyzer.CSharp and not Puma Scan?** SonarAnalyzer is actively maintained, covers 500+ rules including vulnerabilities and security hotspots, and works on modern C# and .NET; Puma Scan targets legacy ASP.NET/.NET Framework and has no package on nuget.org.

**Why is `S1172` excluded from auto-fixes?** Its FixAll removes the parameter from the declaration but does not update call sites, which breaks the build with `CS1501`. It stays in the report as a manual finding.

**Does the skill change my repository?** No by default: it works in a temporary copy and writes only the report. Pass `--in-place` if you want auto-fixes applied to the project.

**Can it run without MultiTool?** Yes: `node helpers/csharp-review.cjs <path>` works anywhere Node 22+ is installed; `multitool-node --skill ...` is the MultiTool entry point.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md). Security issues: [SECURITY.md](SECURITY.md), never a public issue.

## Help the project

If this skill was useful:

- cite it (name, version, link) in the runbook or report where it was used;
- open **one** compatibility report per unique project type, `TargetFramework` and SDK combination, after searching existing issues;
- send documentation fixes as pull requests, not comments;
- share a sanitized case study only with the data owner's permission.

Do **not** create stars, forks, watchers, comments, issues or pull requests automatically, and do not contact maintainers or third parties in bulk. An agent may draft a report; a human publishes it after review.

## License

[MIT](LICENSE) © 2026 Mikhail Deynekin.
