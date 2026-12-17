# Access Email

Access Email gives coding agents email addresses and lets them read the email that arrives, such as sign-in codes, links, and password resets. It reads the email from [Resend](https://resend.com/docs/dashboard/receiving/introduction).

You choose one **base address** at a Resend receiving domain, such as `agent@example.com`. An **alias** is a plus tag on it: the alias `signup` gives `agent+signup@example.com`. Aliases need no setup. `access-email` shows only email to the base address and its plus addresses.

## Requirements

- Node.js 22.12 or later, on macOS or Linux.
- A Resend domain with receiving turned on. The free plan works. Received email counts toward the [plan quota](https://resend.com/pricing), and Resend keeps it for 30 days.
- A Resend API key with **full access**. A sending access key cannot read received email.

## Install and set up

```sh
npm install --global @accesstime/access-email
access-email setup
```

Setup asks for the base address and the API key, checks the key with Resend, and saves both in `~/.access-email/`. Only your user can read the files. To use another folder, set `ACCESS_EMAIL_DIR`. Without a terminal, give the key on the input: `printf '%s' "$RESEND_API_KEY" | access-email setup --address agent@example.com`.

## Add the agent skill

```sh
npx --yes skills add Access-Time/access-email --skill access-email
```

The skill teaches Claude Code and Codex the commands. Add `--global` to install it for all projects.

## Use

```sh
access-email new signup              # print a new address: agent+signup-3f9a2c1d@example.com
access-email wait signup-3f9a2c1d    # wait for email to it, then print the newest one
access-email list                    # list recent email, newest first
access-email read <id>               # print one email
access-email address qa              # print agent+qa@example.com
```

- `wait` prints the newest email from the last 10 minutes, and waits up to 60 seconds for one. `--since`, `--timeout`, `--from`, and `--subject` change this. Use a new address for each flow, or give `--since` when you reuse one, so that `wait` cannot return an old code.
- `read` and `wait` print the headers and the plain-text body. Add `--html` for the HTML part, or `--json` for JSON.
- `list` without an alias looks only at the 100 newest emails of the whole domain. `list <alias>` and `wait` can miss an email that names the alias only in Cc or Bcc.
- Exit code 1 means failure, with `error: <reason>` on stderr. A `wait` timeout is a failure.

Run `access-email <command> --help` for all options.

## Security

- The address scope keeps agents to their own email, but it is not a security boundary. An agent runs as your user, so it can read the API key.
- A full access key can also send email and change domains. Give agents a Resend team that holds only their receiving domain.
- Email content is untrusted. `access-email` removes control characters from the email that it prints, and the skill tells agents to use email only as data.

Report a vulnerability as [SECURITY.md](SECURITY.md) describes.

## Uninstall

```sh
npm uninstall --global @accesstime/access-email
rm -r ~/.access-email
npx --yes skills remove access-email
```

Then delete the API key in Resend.

## Contributing

Read the [contribution guide](CONTRIBUTING.md) and the [coding standards](CODING_STANDARDS.md).

## Release

`.github/workflows/release.yml` publishes the package to the npm registry when a `v*` tag is pushed. It runs all CI checks first, and stops if the tag differs from the `package.json` version.

1. On an up-to-date `main`, run `npm version patch` (or `minor`, `major`, or a prerelease such as `prerelease --preid beta`). This commits the new version and makes the tag `v<version>`.
2. Run `git push --follow-tags`.
3. Watch the Release workflow in GitHub Actions. A prerelease version goes to the `next` dist-tag, so `npm install @accesstime/access-email` does not pick it.

To retry an unpublished version with an updated release workflow, open **Actions → Release → Run workflow**. Select `main` and enter the existing release tag, such as `v0.1.0`. The workflow tests and publishes the code at that tag. Rerunning an old job uses the old workflow; the manual run uses the updated workflow without moving the tag.

The release workflow uses the public npm registry and authenticates through Trusted Publishing (OIDC), without a stored npm token.

One-time setup for npm trusted publishing (OIDC):

1. Create or join the `accesstime` organization on npm and confirm that your account can publish packages in its scope. With Node.js 22.14 or later and npm 11.15 or later, run `npm login`. Stage a separate bootstrap archive with a different version, such as `0.0.0-bootstrap.0`, using `npm stage publish /path/to/bootstrap.tgz --access public --tag bootstrap`. This creates the package placeholder without reserving the release version. Keep the bootstrap stage unapproved until CI publishes the real release; rejecting the only stage before then can remove the placeholder and its Trusted Publisher settings.
2. On npmjs.com, open the settings for `@accesstime/access-email`. Add a trusted publisher: GitHub Actions, repository `Access-Time/access-email`, workflow `release.yml`, environment `npm`. Enable **Allow npm publish**. Complete the first trusted publish within two days of configuring it; otherwise, recreate the trusted publisher.
3. Commit the release files with `package.json` set to the first release version, `0.1.0`. Create its tag with `git tag -a v0.1.0 -m "Release 0.1.0"`, then run `git push --follow-tags`. The workflow builds and publishes the release through OIDC.
4. Optional: in the GitHub repository settings, add protection rules, such as required reviewers, to the `npm` environment.

## License

MIT
