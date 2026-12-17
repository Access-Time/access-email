import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import { type BaseAddress, formatBaseAddress, parseBaseAddress } from "./address.js";
import { CliError } from "./cliError.js";

export interface Settings {
  baseAddress: BaseAddress;
  resendApiKey: string;
}

const configSchema = z.object({ baseAddress: z.string().min(1) });
const credentialsSchema = z.object({ resendApiKey: z.string().min(1) });

/** `ACCESS_EMAIL_DIR` moves the settings folder, such as into a project for local testing. */
export function settingsDirFor(
  environment: Readonly<Record<string, string | undefined>>,
  homeDir: string,
  currentDir: string,
): string {
  const dir = environment.ACCESS_EMAIL_DIR?.trim();
  return dir ? resolve(currentDir, dir) : join(homeDir, ".access-email");
}

export function settingsFiles(settingsDir: string) {
  return {
    config: join(settingsDir, "config.json"),
    credentials: join(settingsDir, "credentials.json"),
  };
}

export async function readBaseAddress(settingsDir: string): Promise<BaseAddress> {
  const file = settingsFiles(settingsDir).config;
  const { baseAddress } = await readSettingsFile(file, configSchema);
  try {
    return parseBaseAddress(baseAddress);
  } catch {
    throw invalidFile(file);
  }
}

export async function readApiKey(settingsDir: string): Promise<string> {
  const file = settingsFiles(settingsDir).credentials;
  return (await readSettingsFile(file, credentialsSchema)).resendApiKey;
}

export async function readSavedSettings(settingsDir: string): Promise<Partial<Settings>> {
  const [baseAddress, resendApiKey] = await Promise.all([
    readBaseAddress(settingsDir).catch(() => undefined),
    readApiKey(settingsDir).catch(() => undefined),
  ]);
  return {
    ...(baseAddress === undefined ? {} : { baseAddress }),
    ...(resendApiKey === undefined ? {} : { resendApiKey }),
  };
}

export async function writeSettings(settingsDir: string, settings: Settings): Promise<void> {
  const files = settingsFiles(settingsDir);
  try {
    await mkdir(settingsDir, { recursive: true, mode: 0o700 });
    await chmod(settingsDir, 0o700);
    await replacePrivateFile(files.credentials, json({ resendApiKey: settings.resendApiKey }));
    await replacePrivateFile(
      files.config,
      json({ baseAddress: formatBaseAddress(settings.baseAddress) }),
    );
  } catch (error) {
    throw new CliError(
      `Could not save all the settings in ${settingsDir} (${errorCode(error) ?? "unknown error"}). Check that your user can write there, then run \`access-email setup\` again.`,
    );
  }
}

async function replacePrivateFile(file: string, content: string): Promise<void> {
  const draft = `${file}.new`;
  await rm(draft, { force: true });
  try {
    await writeFile(draft, content, { mode: 0o600, flag: "wx" });
    await rename(draft, file);
  } catch (error) {
    await rm(draft, { force: true });
    throw error;
  }
}

async function readSettingsFile<T>(file: string, schema: z.ZodType<T>): Promise<T> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if (errorCode(error) === "ENOENT") {
      throw new CliError(
        `access-email is not set up: ${file} is missing. Run \`access-email setup\`.`,
      );
    }
    throw new CliError(
      `Could not read ${file} (${errorCode(error) ?? "unknown error"}). Check that your user can read it.`,
    );
  }
  const result = schema.safeParse(parseJson(text));
  if (!result.success) throw invalidFile(file);
  return result.data;
}

function invalidFile(file: string): CliError {
  return new CliError(`${file} is not valid. Run \`access-email setup\` again.`);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
  return typeof error.code === "string" ? error.code : undefined;
}

function json(value: object): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}
