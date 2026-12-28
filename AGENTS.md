# AGENTS.md

Machine-readable instructions for AI agents working with `csharp-code-review` — a MultiTool
skill that runs a fixed Roslyn analyzer pipeline over a C# project and returns a review
report. A human wrote this file; agents must follow it and must not treat README prose as an
operational contract.

## 1. What this is

A skill plus one Node helper (`helpers/csharp-review.cjs`) that runs, in a fixed order:
restore, compiler gate, StyleCop/Roslynator auto-fixes, SARIF scan (SonarAnalyzer.CSharp +
.NET CA), whitespace formatting and the project's tests. Default mode works in a temporary
copy of the project; the original repository is not modified.

## 2. Download

Preferred (fixed version, no git history):

```bash
curl -L -o csharp-code-review-1.0.1.zip \
  https://github.com/paulmann/csharp-code-review/releases/download/v1.0.1/csharp-code-review-1.0.1.zip
```

Alternative (when tests and docs are needed):

```bash
git clone --depth 1 https://github.com/paulmann/csharp-code-review.git
```

## 3. Install

Global MultiTool skill (all projects):

```bash
mkdir -p ~/.config/gigatool/skills
unzip -q csharp-code-review-1.0.1.zip -d ~/.config/gigatool/skills/
# → ~/.config/gigatool/skills/csharp-code-review/SKILL.md
```

Windows (PowerShell 7):

```powershell
Expand-Archive .\csharp-code-review-1.0.1.zip "$HOME\.config\gigatool\skills" -Force
```

Project-local skill: `<project>/.opencode/skills/csharp-code-review/` (same files).
Requirements: MultiTool with `multitool-node` on PATH; a .NET SDK matching the project.

## 4. Verify before use

```bash
multitool-node --skill csharp-code-review csharp-review.cjs --version
```

Must print exactly three lines:

```text
StyleCop.Analyzers 1.3.180
Roslynator.Analyzers 5.1.1
SonarAnalyzer.CSharp 10.38.0.16364
```

`--help` must exit 0 and mention `--in-place`, `--exclude-diagnostics`, `--suppress`,
`--test-cmd`, `--dotnet`, `--out`, `--warn-as-error`. If any number differs, stop and
report — do not continue with a partial install.

## 5. Use non-interactively

| Rule | Why |
|---|---|
| Default copy mode; never pass `--in-place` without explicit user approval | auto-fixes rewrite source files |
| Pass `--out <dir>` outside the repository | reports and patch do not pollute the tree |
| Pass `--dotnet <exe>` when `global.json` pins an SDK that is not on PATH | the skill refuses to guess |
| Pass `--test-cmd "..."` for projects with a custom test runner | `dotnet test` will not run them |
| Exit codes: 0 pipeline completed, 1 restore/compiler/tests failed, 2 usage or environment | treat 2 as "not run" |

Minimal pipeline:

```bash
multitool-node --skill csharp-code-review csharp-review.cjs /path/to/repo \
  --out /tmp/csharp-review \
  --test-cmd "pwsh -NoProfile -File build/build.ps1 -Task test"
```

Read `csharp-review-report.md` first, then `csharp-review-report.json`. Confirm every finding
in the code before fixing; the auto-fix diff is in `auto-fixes.patch`. Exclude a risky rule
from auto-fixes with `--exclude-diagnostics <ID>`; suppress a rule that contradicts project
conventions with `--suppress <ID>`.

## 6. Report bugs

Open an issue with: skill version (`git tag`), .NET SDK (`dotnet --version`), project type and
`TargetFramework`, the exact command, exit code, and the step table from the report. Never
paste secrets, tokens, private keys or customer source code.
