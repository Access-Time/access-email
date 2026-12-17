# Agent guide

Read the [README](README.md) first, then the [coding standards](CODING_STANDARDS.md). The code is the source of truth.

## Before you finish

- Run `pnpm validate`. `pnpm format` fixes formatting. The package test installs the packed package, so it needs the npm registry.
- When a change alters a command, update `README.md` and `skills/access-email/SKILL.md` in the same change.
- Report the checks that you ran and the checks that you could not run.

## Hard rules

- Never read, print, log, or commit a Resend API key or a `credentials.json` settings file: `~/.access-email/credentials.json`, or `.access-email/credentials.json` in this repository.
- Tests reach Resend only through `testing/fakeResend.ts`. Use a real key only when the operator asks.
- Publish to npm, push tags or branches, and open pull requests only when the operator asks.
- In a pull request description you draft, keep the line `Human review: pending` ([Coding agents](CONTRIBUTING.md#coding-agents)).
