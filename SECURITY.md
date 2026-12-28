# Security Policy

## Supported versions

| Version | Supported |
|---|---|
| latest release | yes |
| older releases | best effort |

## Reporting a vulnerability

Do **not** open a public issue. Use GitHub Security Advisories ("Report a vulnerability" on the repository's Security tab).

Include:

- affected version and commit;
- reproduction steps or a proof of concept;
- impact (what an attacker or a malformed project could cause);
- whether the issue is already public.

You will receive an acknowledgement and a remediation plan. Please allow time for a fix before disclosure.

## What must never be committed

API keys, tokens, passwords, private keys, `.env` files, customer data. If a secret was committed, rotate it immediately and clean the history; deleting the file in a new commit is not enough.

## What the skill does with your code

- The skill runs local .NET SDK commands in a temporary copy of the project; it sends no source code to the network.
- `dotnet restore` downloads the pinned analyzer packages from NuGet into the local NuGet cache.
- Reports contain file paths, line numbers and diagnostic messages; they do not contain environment variables or credentials.
- Auto-fixes modify source files only in the working copy (`--in-place` is opt-in and documented).
