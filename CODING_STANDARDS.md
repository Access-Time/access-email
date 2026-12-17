# Coding standards

Apply these rules when writing, changing, or reviewing code.

- Keep modules focused and interfaces small. Add abstractions only when they solve a current need.
- Use clear, consistent names. Use the domain terms of the [README](README.md): base address, alias, and plus address.
- Keep related code together. Name a file after the one concept that it owns, in camelCase, such as `waitForEmail.ts`. See [Folder structure](#folder-structure).
- Use strict TypeScript. Validate external input where it enters: Zod checks every Resend answer and every settings file. Narrow unknown values instead of bypassing type checks with casts or `any`.
- Pin dependencies to exact versions, including development dependencies. Do not use ranges such as `^`, `~`, or `*`. Update versions deliberately and commit the lockfile with dependency changes. `.npmrc` sets `save-exact=true` for dependency additions.
- Follow the configured lint and formatting rules. `pnpm check` runs Biome and the type check. `pnpm format` fixes formatting.
- Handle errors explicitly. Give each user-facing failure as a `CliError` or a `ResendApiError`, with a message that tells the user what to do next.
- Add colocated unit tests for new or changed logic, including pure functions and shared helpers. Cover observable outcomes, boundary conditions, and relevant errors. Add regression tests for bug fixes. The package test does not replace unit tests.
- Test private helpers through their owning module's public interface. Test static declarations only when their values are a required external contract.
- Make code document itself through clear names, focused functions, and readable structure. Add comments only for unusual behavior, surprising constraints such as a quirk of Resend, or reasons the code cannot express, in one short line. Do not restate what the code does. Improve unclear code before adding an explanation.
- Update `README.md` and `skills/access-email/SKILL.md` when behavior changes.
- Keep changes focused. Run available checks and report failures or checks you could not run.

## Boundaries

- Keep the entry point thin. `src/main.ts` connects the process, the files, the network, the clock, and randomness. Other modules get them as arguments, such as `fetch`, `clock`, `settingsDir`, and `randomId`.
- Reach the Resend REST API only through `src/resendApi.ts`. It classifies each failure (`auth`, `not_found`, `rate_limit`, `unavailable`, `rejected`, `invalid_response`), so callers retry only transient failures.
- Email content is untrusted data. The CLI prints it and never acts on it. Print email text only through `src/formatEmail.ts`, which removes control characters. `--json` output is the one exception.

## Credentials

These rules block a merge.

- The Resend API key lives only in `credentials.json` in the settings folder (`~/.access-email/`, or the folder that `ACCESS_EMAIL_DIR` names), mode `0600`, in a `0700` folder. It never goes into arguments, output, errors, or logs.
- An error names the unusable file or setting, never its value.
- Print the message of an error, never the raw error object: it can carry request headers.

## Testing

Use Vitest for colocated module tests and command tests. Command tests run a command through `runCli`. `tests/package.spec.ts` packs the package, installs it in a temporary project, and runs the installed command. The type check includes the spec files, and the build excludes them.

Treat tests as part of implementation. New, changed, extracted, or moved logic must have direct tests for its observable behavior. A function can need tests even when it is pure, deterministic, short, or already exercised by a command test.

Test through the module's public interface. Private helpers can be covered through the exported function that uses them. Do not require one test per function or a fixed number of assertions. Choose cases that would catch a plausible bug in the behavior.

Replace Resend only at the `fetch` boundary, with `testing/fakeResend.ts`. Model each fake answer on the documented Resend response. Use real temporary folders for files.

### What to test

| Code or change | Useful coverage |
| --- | --- |
| Address parsing and matching | Accepted values, rejected values, letter case, and length limits. Distinguish similar addresses: `agent+qa@example.com` belongs to the base address `agent@example.com`, but `agentx+qa@example.com` and `agent+qa@example.com.evil.example` do not. |
| Duration, time, and limit parsing | Accepted values, rejected values, units, and boundary values, such as `--limit 100` and `--limit 101`. |
| Sorting and filtering | Newest-first order, the `--since`, `--from`, and `--subject` matches, and the scope of the base address and its plus addresses. Check the scope also with a fake Resend that ignores the `to` filter. |
| Email output | Control characters from the sender in headers, list rows, and bodies. |
| Resend answers | Each failure class, invalid JSON, a wrong response shape, network errors, and timeouts, through `testing/fakeResend.ts`. |
| Commands | The exit code, stdout, and stderr, through `runCli`. |
| Settings files | File modes, missing and invalid files, and a failed write that leaves no draft file, in real temporary folders. |
| A bug fix | Add a regression case that reproduces the bug and fails without the fix. |
| Moved or extracted logic | Preserve existing tests. If only command tests covered the logic, add direct module tests at its new location. |

For example, keep this beside `address.ts` in `address.spec.ts`:

```ts
import { expect, test } from "vitest";
import { includesAddressOf } from "./address.js";

const base = { local: "agent", domain: "example.com" };

test("matches plus addresses of the base address without matching similar addresses", () => {
  expect(includesAddressOf(["agent+qa@example.com"], base)).toBe(true);
  expect(includesAddressOf(["agentx+qa@example.com"], base)).toBe(false);
  expect(includesAddressOf(["agent+qa@example.com.evil.example"], base)).toBe(false);
});
```

The expected results come from the address rules. Do not calculate expected results with the same algorithm as the implementation.

### What does not need a standalone test

- Type-only declarations, re-exports, and static data with no required external contract.
- A trivial forwarding function whose behavior is already covered through its caller. Test any branching, conversion, or error handling that it adds.
- Library behavior that our code does not change, such as how commander parses options.
- Private implementation details, such as helper call counts or internal variable values.

For example, asserting that the poll interval equals 2000 milliseconds adds little by itself. A test that `wait` checks again 2 seconds after an answer without a match checks useful behavior. Static values still need coverage when compatibility depends on them, such as exit codes, the `config.json` shape, or the files in the published package.

### Before marking work complete

1. Identify the behavior added, changed, extracted, or moved. Check that each behavior has an appropriate test.
2. Keep module tests beside their source. Update `tests/package.spec.ts` when the package files, the `bin` entry, or the command names change.
3. Run `pnpm validate`. Passing command or package tests alone does not establish module coverage.
4. Report the tests added or updated and the checks run. If existing coverage is sufficient, explain which tests cover the behavior.

A review must flag missing coverage for behavior as a required fix. A passing build or test suite does not waive this requirement.

## Folder structure

```text
src/
  main.ts              # entry point
  program.ts           # commands
  address.ts
  address.spec.ts
  ...
testing/
  fakeResend.ts        # Resend double at the fetch boundary
tests/
  package.spec.ts      # test of the packed package
scripts/
  access-email         # runs the local build with the settings in .access-email/
  linkForAgents.sh     # pnpm agent:link and agent:unlink
skills/access-email/
  SKILL.md             # agent skill that the package ships
```

Keep `src/` flat while it has about 12 modules or fewer, tests not counted. Then group modules in folders named after their responsibility, such as `resend/`, not after a kind of file, such as `utils/` or `types/`.
Keep the tests of a module beside it as `<module>.spec.ts`.
Put shared test doubles in `testing/`, beside `src/`, so that the build never includes them.
Use `tests/` only for tests of the packed package.
