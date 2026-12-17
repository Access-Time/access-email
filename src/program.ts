import { Command, CommanderError } from "commander";
import {
  addressFor,
  type BaseAddress,
  formatBaseAddress,
  includesAddressOf,
  includesAnyAddress,
  newAddress,
  recipientsFor,
} from "./address.js";
import { CliError } from "./cliError.js";
import { parseDuration, parseSince } from "./duration.js";
import { type BodyPart, formatEmail, formatEmailList } from "./formatEmail.js";
import {
  createResendApi,
  type ReceivedEmail,
  type ReceivedEmailSummary,
  type ResendApi,
  ResendApiError,
} from "./resendApi.js";
import { readApiKey, readBaseAddress } from "./settings.js";
import { setup } from "./setup.js";
import type { Prompts } from "./terminal.js";
import { type Clock, WaitTimeoutError, waitForEmail } from "./waitForEmail.js";

export interface Output {
  write(text: string): unknown;
}

export interface CliDependencies {
  version: string;
  settingsDir: string;
  fetch: typeof fetch;
  clock: Clock;
  randomId(): string;
  stdout: Output;
  stderr: Output;
  interactive: boolean;
  prompts: Prompts;
  readInput(): Promise<string>;
}

const newestEmailCount = 100;

interface BodyOptions {
  html?: boolean;
  json?: boolean;
}

export async function runCli(
  argv: readonly string[],
  dependencies: CliDependencies,
): Promise<number> {
  try {
    await createProgram(dependencies).parseAsync([...argv], { from: "user" });
    return 0;
  } catch (error) {
    if (error instanceof CommanderError) return error.exitCode;
    dependencies.stderr.write(`error: ${errorMessage(error)}\n`);
    return 1;
  }
}

function createProgram(dependencies: CliDependencies): Command {
  const { settingsDir, stdout, stderr } = dependencies;
  const print = (text: string) => stdout.write(text.endsWith("\n") ? text : `${text}\n`);
  const apiWithKey = (apiKey: string): ResendApi =>
    createResendApi({
      apiKey,
      fetch: dependencies.fetch,
      userAgent: `access-email/${dependencies.version}`,
    });
  const openApi = async () => apiWithKey(await readApiKey(settingsDir));
  const printEmail = (email: ReceivedEmail, options: BodyOptions) =>
    print(options.json ? json(email) : formatEmail(email, bodyPart(options)));

  const program = new Command("access-email")
    .description(
      "Give coding agents email addresses, and let them read the email that arrives, through Resend.",
    )
    .version(dependencies.version, "-v, --version", "print the version")
    .helpOption("-h, --help", "print help")
    .helpCommand(false)
    .configureOutput({
      writeOut: (text) => stdout.write(text),
      writeErr: (text) => stderr.write(text),
    })
    .exitOverride()
    .addHelpText(
      "after",
      "\nAn alias is the tag after the + of the base address from setup, as in agents+ALIAS@example.com.\nSettings: ~/.access-email/, or the folder that ACCESS_EMAIL_DIR names.\nExit codes: 0 when the command succeeds, 1 when it fails or times out.",
    );

  program
    .command("setup")
    .description(
      "Save the Resend API key and the base address in ~/.access-email/, or in the folder that ACCESS_EMAIL_DIR names.",
    )
    .option("--address <address>", "the base address, such as agents@example.com")
    .addHelpText(
      "after",
      "\nIn a terminal, setup asks for the values. Otherwise it reads the API key from the input.",
    )
    .action(async (options: { address?: string }) => {
      await setup(options, {
        settingsDir,
        interactive: dependencies.interactive,
        prompts: dependencies.prompts,
        readInput: dependencies.readInput,
        verifyApiKey: async (apiKey) => {
          await apiWithKey(apiKey).listReceivedEmails({ limit: 1 });
        },
        print: (text) => stdout.write(text),
      });
    });

  program
    .command("new")
    .description("Print a new, unique address. Use one for each flow that sends email.")
    .argument("[prefix]", "the start of the new alias", "agent")
    .action(async (prefix: string) => {
      print(newAddress(prefix, await readBaseAddress(settingsDir), dependencies.randomId));
    });

  program
    .command("address")
    .description("Print the address of an alias.")
    .argument("<alias>", "an alias, such as signup, or a plus address of the base address")
    .action(async (alias: string) => {
      print(addressFor(alias, await readBaseAddress(settingsDir)));
    });

  program
    .command("list")
    .description("List email to the base address and its plus addresses, newest first.")
    .argument("[alias]", "show only email to this alias or plus address")
    .option("-n, --limit <count>", "the number of emails to show, from 1 to 100", "10")
    .option("--json", "print JSON")
    .addHelpText(
      "after",
      `\nWithout an alias, list looks only at the ${newestEmailCount} newest emails that Resend received for the domain.`,
    )
    .action(async (alias: string | undefined, options: { limit: string; json?: boolean }) => {
      const limit = parseLimit(options.limit);
      const base = await readBaseAddress(settingsDir);
      const api = await openApi();
      const to = alias === undefined ? undefined : recipientsFor(alias, base);
      const query = to === undefined ? {} : { to };
      const emails = (await api.listReceivedEmails({ ...query, limit: newestEmailCount }))
        .filter((email) =>
          to === undefined ? sentToBase(email, base) : includesAnyAddress(recipientsOf(email), to),
        )
        .slice(0, limit);
      if (options.json) print(json(emails));
      else if (emails.length > 0) print(formatEmailList(emails));
      else if (to === undefined) {
        print(`No email to ${formatBaseAddress(base)} or its plus addresses.`);
      } else print(`No email to ${to.join(" or ")}.`);
    });

  program
    .command("read")
    .description("Print one received email.")
    .argument("<id>", "the email ID from list or wait")
    .option("--html", "print the HTML body instead of the plain-text body")
    .option("--json", "print JSON with both bodies")
    .action(async (id: string, options: BodyOptions) => {
      const base = await readBaseAddress(settingsDir);
      const email = await (await openApi()).getReceivedEmail(id);
      if (!sentToBase(email, base)) {
        throw new CliError(
          `The email ${id} was not sent to ${formatBaseAddress(base)} or one of its plus addresses. Find the ID with \`access-email list\`.`,
        );
      }
      printEmail(email, options);
    });

  program
    .command("wait")
    .description("Wait for email to an alias, then print the newest email that matches.")
    .argument("<alias>", "an alias, such as signup, or a plus address of the base address")
    .option(
      "--since <time>",
      "count email received after this time: ISO 8601, or a duration before now",
      "10m",
    )
    .option("--timeout <duration>", "stop waiting after this duration, such as 90s or 5m", "60s")
    .option("--from <text>", "only email with a sender that contains this text")
    .option("--subject <text>", "only email with a subject that contains this text")
    .option("--html", "print the HTML body instead of the plain-text body")
    .option("--json", "print JSON with both bodies")
    .action(
      async (
        alias: string,
        options: BodyOptions & { since: string; timeout: string; from?: string; subject?: string },
      ) => {
        const since = parseSince(options.since, dependencies.clock.now());
        const timeoutMilliseconds = parseDuration(options.timeout);
        const recipients = recipientsFor(alias, await readBaseAddress(settingsDir));
        const api = await openApi();
        stderr.write(
          `Waiting up to ${Math.round(timeoutMilliseconds / 1000)} seconds for email to ${recipients.join(" or ")}...\n`,
        );
        const email = await waitForEmail(
          api,
          { recipients, since, timeoutMilliseconds, from: options.from, subject: options.subject },
          dependencies.clock,
        ).catch((error: unknown) => {
          if (!(error instanceof WaitTimeoutError)) throw error;
          throw new CliError(
            `${error.message} To see recent email to this address, run \`access-email list ${alias.trim()}\`.`,
          );
        });
        printEmail(email, options);
      },
    );

  return program;
}

function sentToBase(
  email: ReceivedEmailSummary & { receivedFor?: readonly string[] },
  base: BaseAddress,
): boolean {
  return includesAddressOf([...recipientsOf(email), ...(email.receivedFor ?? [])], base);
}

function recipientsOf({ to, cc, bcc }: ReceivedEmailSummary): string[] {
  return [...to, ...cc, ...bcc];
}

function parseLimit(input: string): number {
  const limit = Number(input);
  if (!/^\d+$/.test(input) || limit < 1 || limit > 100) {
    throw new CliError(`"${input}" is not a valid limit. Give a whole number from 1 to 100.`);
  }
  return limit;
}

function bodyPart(options: BodyOptions): BodyPart {
  return options.html ? "html" : "text";
}

/** JSON.stringify leaves DEL, C1 controls, and the line separators raw; a terminal can act on them. */
function json(value: unknown): string {
  const text = JSON.stringify(value, null, 2).replace(
    /[\u007f-\u009f\u2028\u2029]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
  return `${text}\n`;
}

function errorMessage(error: unknown): string {
  if (error instanceof CliError || error instanceof ResendApiError) return error.message;
  if (error instanceof Error) return `Unexpected failure: ${error.message}`;
  return "Unexpected failure.";
}
