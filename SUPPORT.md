# Support

## Where to ask

| Question | Where |
|---|---|
| A run misbehaves or a step fails | issue via the "Bug report" form |
| A check or an analyzer should change | issue via the "Feature request" form |
| A vulnerability | privately, per [SECURITY.md](SECURITY.md) |

## What to include

- the skill version and commit (`git tag`, `git log -1 --oneline`);
- the .NET SDK version: `dotnet --version`, and the project `TargetFramework`;
- the exact command and its exit code;
- the step table from `csharp-review-report.md` and the last lines of output;
- never secrets, tokens, private keys or customer source code.

## What to expect

The project is maintained by one person, so answers are not instant. An accepted change appears
in `[Unreleased]` of [CHANGELOG.md](CHANGELOG.md).

## Language

Issues and pull requests are welcome in English or Russian. English files are canonical,
`*.ru.md` carries the translation.
