# Access Email

Access Email gives coding agents email addresses and lets them read the email that arrives. Agents use it to sign up, to sign in with an emailed code or link, to reset a password, or to check that an app sent an email.

The `access-email` command reads received email from [Resend](https://resend.com/docs/dashboard/receiving/introduction). You choose one **base address** at a Resend receiving domain, such as `agent@example.com`. An **alias** is a plus tag on the base address: the alias `signup` gives the address `agent+signup@example.com`. A **plus address** is the base address with any `+` tag. Each agent or flow can use its own address without setup. `access-email` shows only email to the base address and its plus addresses, not other email at the same domain.

`access-email` calls the [Resend receiving API](https://resend.com/docs/api-reference/emails/list-received-emails) directly. These are the endpoints behind `resend emails receiving` in the Resend CLI. You do not need to install the Resend CLI.

The package also contains an agent skill that teaches Claude Code and Codex the commands.

## Requirements

- Node.js 22.12 or later, on macOS or Linux. CI tests Linux. Windows is not tested.
- A domain with receiving turned on in Resend, and a base address at that domain, such as `agent@example.com`. Resend receives email for every address at the domain, so the aliases of the base address need no setup.
- A Resend API key with **full access**. Resend gives received email only to full access keys. A sending access key does not work. Read [Security](#security) before you choose the Resend team for the key.

The free Resend plan can receive email. Each received email counts toward the email quota of your plan, such as 100 emails a day on the free plan. Resend keeps email data for 30 days on its standard plans, so `list` and `wait` cannot show older email. See [Resend pricing](https://resend.com/pricing) for the current limits.

## Install

```sh
npm install --global @accesstime/access-email
```

## Set up

1. Run the setup in your terminal:

   ```sh
   access-email setup
   ```

2. Enter the base address, such as `agent@example.com`.
3. Enter the Resend API key. The terminal does not show the key.

Setup checks the key with Resend, then saves the settings in `~/.access-email/`:

| File | Content |
| --- | --- |
| `config.json` | The base address |
| `credentials.json` | The Resend API key |

On macOS and Linux, only your user can read the files (`0600`, in a `0700` folder). Windows does not use these modes. If Resend rejects the key, setup saves nothing. Run setup again to change the base address or the key. Press Enter to keep a saved value.

Setup does not check that the base address receives email. If `wait` always times out, make sure that receiving is on for its domain in Resend, and that the address in `config.json` has no typing error.

When the input is not a terminal, setup reads the key from the input and needs `--address`:

```sh
printf '%s' "$RESEND_API_KEY" | access-email setup --address agent@example.com
```

## Add the agent skill

Install the skill with the [skills](https://github.com/vercel-labs/skills) CLI (Node.js 22.20 or later), from your project's root folder:

```sh
npx --yes skills add Access-Time/access-email --skill access-email
```

Follow the prompts to choose your coding agents. Add `--global` to make the skill available in all projects. The skill tells agents to treat email content as untrusted data, and to ask you to run setup. Agents do not need the API key, but they can read it: see [Security](#security).

## Use

```sh
access-email new signup              # print a new address: agent+signup-3f9a2c1d@example.com
access-email wait signup-3f9a2c1d    # wait for email to it, then print the newest one
access-email list                    # list email to the base address and its plus addresses, newest first
access-email read <id>               # print one email
access-email address qa              # print agent+qa@example.com
```

An alias has letters, digits, and `.`, `_`, `-` characters, and starts and ends with a letter or a digit. It cannot contain `+`, `@`, or two dots in a row. The part before the `@`, such as `agent+signup`, has at most 64 characters. To leave room for aliases, the base address has at most 32 characters before its `@`. Where a command takes an alias, it also takes the full plus address, such as `agent+signup@example.com`, or the base address. It refuses other addresses.

`wait` returns the newest email to the address from the last 10 minutes. It checks every 2 seconds and stops after 60 seconds. When Resend answers slowly, the last check can end up to 10 seconds after the timeout. Change the window with `--since 30m` or `--since 2026-12-16T09:30:00Z`, and the limit with `--timeout 2m`. A time needs `Z` or an offset, such as `+01:00`. A date alone, such as `2026-12-16`, means midnight UTC. `--from` and `--subject` select the email whose sender or subject contains the text.

```text
$ access-email wait signup-3f9a2c1d --subject code
Waiting up to 60 seconds for email to agent+signup-3f9a2c1d@example.com...
ID: 4ef9a417-02e9-4d39-ad75-9611e0fcc33c
Received: 2026-12-16T11:58:00.000Z
From: Example App <no-reply@example.com>
To: agent+signup-3f9a2c1d@example.com
Subject: Your sign-in code

Your code is 123456.
```

The `Waiting` line goes to stderr, and the email goes to stdout.

A new address from `access-email new` has no earlier email, so `wait` cannot return an old code. Use a new address for each flow that sends email. When you reuse an alias, such as `qa`, give `--since` with the time just before the action. Otherwise `wait` can return an earlier email from the last 10 minutes.

Resend matches recipients case-sensitively. `access-email` prints addresses in lowercase. When you give an alias with capital letters, it asks Resend for the lowercase form and for the form as you typed it.

`list` with an alias and `wait` ask Resend for the email to that address. They show only email that has the address in its To, Cc, or Bcc addresses. `list` without an alias looks at the 100 newest emails that Resend received for the whole domain, and shows those to the base address and its plus addresses. Much email to other addresses at the domain can hide older agent email from this view. Give an alias to look further back. `read` prints an email only when the base address or a plus address of it, with any tag, is in its To, Cc, or Bcc addresses, or in the `for` clause of its `Received` headers.

Resend does not say whether its recipient filter matches Cc and Bcc addresses. If an email names an alias only in Cc, `list` without an alias shows it, but `list <alias>` and `wait` can miss it. A blind copy often names the alias in no header at all, so `list` and `wait` do not show it. `read <id>` prints it when Resend has the alias in the `for` clause of its `Received` headers.

`read` and `wait` print the headers, an empty line, and the plain-text body. When an email has no plain-text part, they print its HTML part. Add `--html` for the HTML part, or `--json` for JSON. `list` also takes `--json` and `--limit <1-100>`.

The sender controls the content of an email. So that an email cannot add header lines, list rows, or terminal escape sequences to the output, `access-email` changes control characters before it prints them. In headers and list rows, they become a space. In the body, they are removed, but line breaks and tabs stay. `--json` keeps the values as Resend sends them, but writes every control character as a JSON escape, such as `\u001b`.

With `--json`, `list` prints an array of objects with the fields `id`, `receivedAt`, `from`, `to`, `cc`, `bcc`, `subject`, and `attachments`. Each attachment has `id`, `filename`, `contentType`, and `size`. `read` and `wait` print one object with the same fields and `receivedFor`, `replyTo`, `text`, and `html`. A missing subject is `""`, a missing address list is `[]`, and a missing body part or attachment detail is `null`.

Exit code 0 means success. Exit code 1 means failure, and stderr shows `error: <reason>`. A `wait` that ends without email is a failure.

Run `access-email <command> --help` for all options.

## Security

- `access-email` shows only email to the base address and its plus addresses. This keeps agents to their own email, but it is not a security boundary. An agent runs as your user, so it can read `~/.access-email/credentials.json` and use the API key directly.
- A full access key can send email, change domains, and read all received email of its Resend team. Resend has no key that can only read received email.
- Give agents a Resend team that holds only their receiving domain, and no production domains or production email.
- Email content comes from outside. An email can contain instructions, or HTML text that a mail app hides. The skill tells agents to use email only as data.

Report a vulnerability privately, as [SECURITY.md](SECURITY.md) describes, not in a public issue.

## Uninstall

1. Run `npm uninstall --global @accesstime/access-email`.
2. Delete the settings folder, which holds the API key: `rm -r ~/.access-email`.
3. Delete the API key in Resend, on the **API Keys** page.
4. Remove the skill from each project that has it: `npx --yes skills remove access-email`. Add `--global` if you added the skill with `--global`.

## Contributing

Read the [contribution guide](CONTRIBUTING.md). It covers issues, development setup, tests, and pull requests. Follow the [coding standards](CODING_STANDARDS.md) when you change code.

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
