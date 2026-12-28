# csharp-code-review

MultiTool skill that runs a fixed Roslyn analyzer pipeline over a C# codebase and returns a
review report: compiler gate, StyleCop/Roslynator auto-fixes, SonarAnalyzer security scan,
.NET CA reliability checks, whitespace formatting and tests.

## Start here

| Step | Page | Why |
|---|---|---|
| 1 | [Pipeline](01-Pipeline.md) | the seven steps and why the order is fixed |
| 2 | [Configuration](02-Configuration.md) | options, convention detection, suppressions, tests |
| 3 | [Troubleshooting](03-Troubleshooting.md) | failure modes and the worked MD Viewer profile |

## Quick command

```bash
multitool-node --skill csharp-code-review csharp-review.cjs /path/to/repo --out /tmp/review
```

The report directory gets `csharp-review-report.md`, `csharp-review-report.json`,
`diagnostics.md` and `auto-fixes.patch`. By default the skill works in a temporary copy and
does not modify the repository; pass `--in-place` only on an explicit request.

## What is inside

| File | Responsibility |
|---|---|
| `SKILL.md` | skill contract: order rationale, configuration rules, traps |
| `helpers/csharp-review.cjs` | pipeline orchestrator, Node built-ins only |
| `references/analyzers.md` | package versions, rule families, risky auto-fixes, CI example |
| `references/conbat-profile.md` | worked profile: nested projects without a root solution, legacy naming rules |
| `tests/check.cjs` | 56 static checks of the skill tree |
| `tests/fixture/` | small .NET 10 project for the CI smoke job |

## Links

- [Repository](https://github.com/paulmann/csharp-code-review)
- [Releases](https://github.com/paulmann/csharp-code-review/releases)
- [Issues](https://github.com/paulmann/csharp-code-review/issues)
- [CHANGELOG](https://github.com/paulmann/csharp-code-review/blob/main/CHANGELOG.md)
- [AGENTS.md](https://github.com/paulmann/csharp-code-review/blob/main/AGENTS.md)
