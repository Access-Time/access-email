import { formatBaseAddress, parseBaseAddress } from "./address.js";
import { CliError } from "./cliError.js";
import { ResendApiError } from "./resendApi.js";
import { readSavedSettings, settingsFiles, writeSettings } from "./settings.js";
import type { Prompts } from "./terminal.js";

export interface SetupOptions {
  address?: string | undefined;
}

export interface SetupDependencies {
  settingsDir: string;
  interactive: boolean;
  prompts: Prompts;
  readInput(): Promise<string>;
  verifyApiKey(apiKey: string): Promise<void>;
  print(text: string): void;
}

export async function setup(options: SetupOptions, dependencies: SetupDependencies): Promise<void> {
  const saved = await readSavedSettings(dependencies.settingsDir);
  const savedAddress = saved.baseAddress && formatBaseAddress(saved.baseAddress);
  const baseAddress = parseBaseAddress(
    options.address ?? (await askBaseAddress(savedAddress, dependencies)),
  );
  const resendApiKey = await askApiKey(saved.resendApiKey, dependencies);

  dependencies.print("Checking the API key with Resend...\n");
  try {
    await dependencies.verifyApiKey(resendApiKey);
  } catch (error) {
    if (error instanceof ResendApiError) {
      throw new CliError(`Setup saved nothing. ${error.message}`);
    }
    throw error;
  }

  await writeSettings(dependencies.settingsDir, { baseAddress, resendApiKey });
  const files = settingsFiles(dependencies.settingsDir);
  dependencies.print(
    [
      `Saved the base address ${formatBaseAddress(baseAddress)} in ${files.config}.`,
      `Saved the API key in ${files.credentials}. On macOS and Linux, only your user can read this file.`,
      "Make an address to try it: access-email new",
      "",
    ].join("\n"),
  );
}

async function askBaseAddress(
  savedAddress: string | undefined,
  dependencies: SetupDependencies,
): Promise<string> {
  if (!dependencies.interactive) {
    throw new CliError("Give the base address with --address when the input is not a terminal.");
  }
  const suggestion = savedAddress === undefined ? "" : ` [${savedAddress}]`;
  const answer = await dependencies.prompts.ask(
    `Base address in Resend, such as agents@example.com${suggestion}: `,
  );
  const address = answer || savedAddress;
  if (!address) throw new CliError("Setup needs a base address. Nothing was saved.");
  return address;
}

async function askApiKey(
  savedKey: string | undefined,
  dependencies: SetupDependencies,
): Promise<string> {
  if (!dependencies.interactive) {
    const key = (await dependencies.readInput()).trim();
    if (!key) {
      throw new CliError(
        "Give the Resend API key on the standard input, for example: printf '%s' \"$KEY\" | access-email setup --address agents@example.com",
      );
    }
    return key;
  }
  const keep = savedKey === undefined ? "" : " (press Enter to keep the saved key)";
  const key = await dependencies.prompts.askSecret(`Resend API key with full access${keep}: `);
  const apiKey = key || savedKey;
  if (!apiKey) throw new CliError("Setup needs a Resend API key. Nothing was saved.");
  return apiKey;
}
