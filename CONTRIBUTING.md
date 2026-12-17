# Contributing to Access Email

Contributions can include bug fixes, tests, documentation, and agent skill updates.

Read the [README](README.md) for what the command does. Follow the [coding standards](CODING_STANDARDS.md). The code is the source of truth.

## Before you start

1. Search the existing [issues](https://github.com/Access-Time/access-email/issues) and pull requests for related work.
2. Open a **Bug report** or **Feature request** from the [issue templates](https://github.com/Access-Time/access-email/issues/new/choose). Explain why the change is needed and the expected result.
3. Wait for a maintainer to approve the issue's scope in a comment before you implement it.

Only straightforward corrections, such as typos or broken documentation links, can go directly to a pull request without an approved issue. Changes to behavior need an approved issue, even when the code change is small. If you are not sure, open an issue first.

Keep the implementation within the approved scope. If the scope changes, update the issue and get maintainer approval before you do the additional work.

Keep discussions respectful. Explain the problem with a change and suggest a useful next step.

## Contribution flow

1. Open an issue that explains the need.
2. Get maintainer approval before implementation.
3. Make the approved change and add the required tests.
4. Open a pull request that links the issue and the approval comment. Report the validation results.
5. Address review comments. A maintainer reviews the change for merge.

For a straightforward correction covered by the exception above, start with the change and explain it in the pull request.

## Report a bug or suggest a feature

For a bug report, include:

- The output of `access-email --version`, your Node.js version, and your operating system.
- The commands that you ran, as numbered steps that reproduce the problem.
- The expected behavior and the actual behavior.
- The full output of the command that failed. A failure prints `error: <reason>` on stderr.

Never include your Resend API key or the contents of `~/.access-email/credentials.json`. Replace real addresses with placeholders, such as `agent+qa@example.com`. Remove sign-in codes, links, and other private content from email that you quote.

For a feature request, describe the task you cannot complete, your current workaround, and the behavior you want.

Report a security vulnerability privately, as [SECURITY.md](SECURITY.md) describes, not in an issue.

## Set up development

Use Node.js 22.12 or later and the exact pnpm version in `package.json` under `packageManager`. `.nvmrc` names the Node.js version that the maintainers use.

1. Fork the repository on GitHub.
2. Clone your fork and open its root folder in a terminal.
3. Install the pinned pnpm version if it is not available.
4. Install the dependencies:

   ```sh
   pnpm install --frozen-lockfile
   ```

5. Create a branch for your change:

   ```sh
   git switch -c fix/short-description
   ```

The tests need no Resend account: `testing/fakeResend.ts` replaces the Resend API.

### Try the command

For local testing, keep the Resend settings in this repository, in `.access-email/`. Git ignores that folder, and npm does not pack it. Use your own Resend account with a test receiving domain and a full access API key. Do not use a production domain.

Run the command with the `access-email` script. The script builds the code, then runs it with the settings in `.access-email/`. `-s` hides the lines that pnpm adds, so the output is the same as from an installed command:

```sh
pnpm -s access-email setup
pnpm -s access-email new test
pnpm -s access-email wait <alias>
```

To try setup without changing your test settings, set `ACCESS_EMAIL_DIR` to a temporary folder:

```sh
ACCESS_EMAIL_DIR="$(mktemp -d)" pnpm -s access-email setup
```

### Test the skill with an agent

1. Save the test settings with `pnpm -s access-email setup`.
2. Run `pnpm agent:link`. It builds the code and links the skill into `.claude/skills/` and `.agents/skills/` of this repository. It also links `~/.local/bin/access-email` to `scripts/access-email`, which runs this repository's build with the settings in `.access-email/`.
3. Start a new agent session in this repository, and give it a task that needs an email address.
4. After a code change, run `pnpm build`. The command link always runs the last build.
5. To remove both links, run `pnpm agent:unlink`.

The command link works in every folder on your machine, not only in this repository. If `~/.local/bin` is not on your `PATH`, set `ACCESS_EMAIL_BIN_DIR` to a folder that is, for both `pnpm agent:link` and `pnpm agent:unlink`.

To test the package as users get it, install a packed copy instead:

```sh
pack_dir="$(mktemp -d)"
npm pack --pack-destination "$pack_dir"
npm install --global "$pack_dir"/*.tgz
```

Install it again after each change. To remove it, run `npm uninstall --global @accesstime/access-email`.

## Make a change

- Follow the issue approval rule above. Keep the change within the approved scope.
- Keep each pull request focused on one problem. Avoid unrelated cleanup and dependency updates.
- Put each change where the [folder structure](CODING_STANDARDS.md#folder-structure) says, and keep within the [boundaries](CODING_STANDARDS.md#boundaries).
- When a change alters a command, update `README.md` and `skills/access-email/SKILL.md` in the same pull request. The package test checks that each command that the skill names exists.
- Update `tests/package.spec.ts` when the package files, the `bin` entry, or the command names change.
- When the fake models a Resend response or error, follow the [Resend API reference](https://resend.com/docs/api-reference/introduction). Link the page that you used in the pull request.
- Pin dependencies to exact versions, and include `pnpm-lock.yaml` with dependency changes.
- Run `pnpm format` to fix formatting.

Keep secrets out of commits, issues, and logs. The [credential rules](CODING_STANDARDS.md#credentials) say how the CLI handles the Resend API key.

## Coding agents

You can use coding agents to help with a contribution. The same issue approval, coding standards, and testing rules apply. Agents also follow [AGENTS.md](AGENTS.md).

A person must review every change before requesting maintainer review. Fully automated submissions without human review are not accepted. You are responsible for the submitted change, including code, tests, documentation, and dependencies that an agent produced.

Before you request review:

1. Read the complete diff and remove unrelated changes.
2. Check that the change solves the approved problem and that the tests check the expected behavior.
3. Verify the reported checks and their results. Explain anything that was skipped or failed.
4. Make sure you can explain how the change works and respond to review comments.

### Human review marker

The pull request template starts with `Human review: pending`. After the review above, the human contributor replaces it with `Human review: complete`.

**Instruction for coding agents:** Include the exact line `Human review: pending` in every pull request description you draft. Leave this marker for the human contributor to update. Do not remove it or claim that human review is complete on their behalf. You can report the checks you ran separately.

This marker is a reminder and a signal of pending review. Its presence or absence does not prove who reviewed the change.

## Test your change

Run the commands from the repository root.

| Command | Purpose |
| --- | --- |
| `pnpm validate` | Run every check: `pnpm check`, `pnpm test`, and `pnpm test:package`. |
| `pnpm check` | Check formatting, lint rules (Biome), and types. |
| `pnpm test` | Run the unit and command tests (Vitest). |
| `pnpm test:package` | Build and pack the package, install it in a temporary project, and run the installed command. It needs access to the npm registry. |
| `pnpm format` | Fix formatting. |

For a shorter feedback cycle, run `pnpm exec vitest` in watch mode, or give it one spec file, such as `pnpm exec vitest run src/address.spec.ts`.

Add direct tests for new or changed logic. Add a regression test for a bug fix that fails without the fix. Cover the observable behavior, the relevant boundary cases, and the errors. Follow the [testing standards](CODING_STANDARDS.md#testing).

Before you submit code, run `pnpm validate`. CI runs the same checks on Node.js 22.12 and 24 for each pull request and each push to `main`.

The tests never call Resend. Some changes depend on Resend behavior that its documentation does not state, such as how the recipient filter matches addresses. For these, also try the change with your own Resend account, as in [Try the command](#try-the-command). Say in the pull request what you tried and what you could not try.

Documentation-only changes need a check of links, commands, and accuracy. They do not need the test suites.

## Submit a pull request

1. Update your branch with the latest changes from the repository's `main` branch.
2. Review your diff. Remove generated output, debug code, credentials, and unrelated changes.
3. Push your branch to your fork and open a pull request against `main`.
4. Give the pull request a clear title. Describe the problem and the resulting behavior. Link the issue and the approval comment, or explain why the change is a straightforward correction.
5. List the checks you ran and their results. Explain any skipped or failing checks.
6. Respond to review comments and keep the pull request description current as the change evolves.

Small pull requests are easier to review. Use a draft pull request when you want feedback before the work is complete.

Version changes and publishing to npm are maintainer tasks. See the [release instructions](README.md#release).

Access Email uses the [MIT license](LICENSE). Keep the license notices of third-party code that you add.
