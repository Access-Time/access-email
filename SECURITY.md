# Security policy

## Report a vulnerability

Report a vulnerability privately. Do not report it in a public issue, discussion, or pull request.

1. Open the [vulnerability report form](https://github.com/Access-Time/access-email/security/advisories/new). You can also open the repository's **Security** tab and select **Report a vulnerability**.
2. Give the affected version (`access-email --version`) and the steps that reproduce the problem.
3. Say what an attacker can do, and what the attacker needs first.

Never include a real Resend API key, the contents of `~/.access-email/credentials.json`, real addresses, or private email content. Use placeholders, such as `agent+qa@example.com`.

A maintainer answers in the private report. The maintainers publish the advisory after a fixed version is on npm.

## Supported versions

Only the latest published version gets security fixes.

## Scope

In scope:

- The `access-email` command and the npm package.
- The agent skill in `skills/access-email/`.
- The workflows in `.github/workflows/`.

These known limits are not vulnerabilities. The [README](README.md#security) describes them:

- An agent that runs as your user can read the Resend API key.
- The Resend API key has full access, because Resend has no key that can only read received email.

Report problems in the Resend service or API to Resend.
