import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import {
  readApiKey,
  readBaseAddress,
  readSavedSettings,
  settingsDirFor,
  writeSettings,
} from "./settings.js";

const posixOnly = process.platform === "win32" ? test.skip : test;
let root: string;
let settingsDir: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "access-email-settings-"));
  settingsDir = join(root, ".access-email");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const baseAddress = { local: "agents", domain: "example.com" };
const settings = { baseAddress, resendApiKey: "re_test_secret" };

test("reads back the settings that it writes", async () => {
  await writeSettings(settingsDir, settings);
  expect(await readBaseAddress(settingsDir)).toEqual(baseAddress);
  expect(await readApiKey(settingsDir)).toBe("re_test_secret");
});

test("saves the base address as text in config.json", async () => {
  await writeSettings(settingsDir, settings);
  const config = JSON.parse(await readFile(join(settingsDir, "config.json"), "utf8"));
  expect(config).toEqual({ baseAddress: "agents@example.com" });
});

test("keeps the API key out of config.json", async () => {
  await writeSettings(settingsDir, settings);
  const config = await readFile(join(settingsDir, "config.json"), "utf8");
  expect(config).not.toContain("re_test_secret");
});

posixOnly("makes the folder and the credentials file private to the user", async () => {
  await writeSettings(settingsDir, settings);
  expect((await stat(settingsDir)).mode & 0o777).toBe(0o700);
  expect((await stat(join(settingsDir, "credentials.json"))).mode & 0o777).toBe(0o600);
});

posixOnly("makes an existing credentials file private when it replaces it", async () => {
  await mkdir(settingsDir, { mode: 0o755 });
  await writeFile(join(settingsDir, "credentials.json"), "{}", { mode: 0o644 });
  await writeSettings(settingsDir, settings);
  expect((await stat(settingsDir)).mode & 0o777).toBe(0o700);
  expect((await stat(join(settingsDir, "credentials.json"))).mode & 0o777).toBe(0o600);
  expect(await readApiKey(settingsDir)).toBe("re_test_secret");
});

test("names the folder when it cannot save the settings", async () => {
  await writeFile(join(root, "file"), "");
  const unwritable = join(root, "file", ".access-email");
  await expect(writeSettings(unwritable, settings)).rejects.toThrow(
    `Could not save all the settings in ${unwritable} (ENOTDIR). Check that your user can write there, then run \`access-email setup\` again.`,
  );
});

test("removes the draft with the key when it cannot replace the credentials file", async () => {
  await mkdir(join(settingsDir, "credentials.json"), { recursive: true });
  await expect(writeSettings(settingsDir, settings)).rejects.toThrow(
    "Could not save all the settings",
  );
  expect(await readdir(settingsDir)).toEqual(["credentials.json"]);
});

test("leaves no draft files after it saves", async () => {
  await writeSettings(settingsDir, settings);
  await writeSettings(settingsDir, settings);
  expect((await readdir(settingsDir)).sort()).toEqual(["config.json", "credentials.json"]);
});

test("replaces earlier settings", async () => {
  await writeSettings(settingsDir, settings);
  const other = { local: "bots", domain: "inbound.example.org" };
  await writeSettings(settingsDir, { baseAddress: other, resendApiKey: "re_new" });
  expect(await readBaseAddress(settingsDir)).toEqual(other);
  expect(await readApiKey(settingsDir)).toBe("re_new");
});

describe("before setup", () => {
  test.each([
    ["base address", readBaseAddress, "config.json"],
    ["API key", readApiKey, "credentials.json"],
  ])("tells the user to run setup when the %s is missing", async (_name, read, file) => {
    await expect(read(settingsDir)).rejects.toThrow(
      `access-email is not set up: ${join(settingsDir, file)} is missing. Run \`access-email setup\`.`,
    );
  });

  test("gives no saved settings", async () => {
    expect(await readSavedSettings(settingsDir)).toEqual({});
  });
});

describe("damaged files", () => {
  beforeEach(async () => {
    await mkdir(settingsDir, { recursive: true });
  });

  test.each([
    ["not JSON", "re_leaked_secret"],
    ["the wrong shape", JSON.stringify({ apiKey: "re_leaked_secret" })],
    ["an empty key", JSON.stringify({ resendApiKey: "" })],
  ])("rejects a credentials file with %s without showing its content", async (_case, content) => {
    await writeFile(join(settingsDir, "credentials.json"), content);
    const error = await readApiKey(settingsDir).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect(String(error)).toContain(
      "credentials.json is not valid. Run `access-email setup` again.",
    );
    expect(String(error)).not.toContain("re_leaked_secret");
  });

  test.each([
    ["the wrong shape", { domain: "example.com" }],
    ["a base address that is not valid", { baseAddress: "agents+tag@example.com" }],
  ])("rejects a config file with %s", async (_case, config) => {
    await writeFile(join(settingsDir, "config.json"), JSON.stringify(config));
    await expect(readBaseAddress(settingsDir)).rejects.toThrow(
      `${join(settingsDir, "config.json")} is not valid. Run \`access-email setup\` again.`,
    );
  });

  test("names the reason when a settings file cannot be read", async () => {
    await mkdir(join(settingsDir, "config.json"));
    await expect(readBaseAddress(settingsDir)).rejects.toThrow(
      `Could not read ${join(settingsDir, "config.json")} (EISDIR). Check that your user can read it.`,
    );
  });

  test("gives the saved settings that are still valid", async () => {
    await writeFile(
      join(settingsDir, "config.json"),
      JSON.stringify({ baseAddress: "Agents@Example.com" }),
    );
    await writeFile(join(settingsDir, "credentials.json"), "not json");
    expect(await readSavedSettings(settingsDir)).toEqual({ baseAddress });
  });
});

describe("settingsDirFor", () => {
  test.each([
    [{}, "/home/me/.access-email"],
    [{ ACCESS_EMAIL_DIR: "" }, "/home/me/.access-email"],
    [{ ACCESS_EMAIL_DIR: "  " }, "/home/me/.access-email"],
    [{ ACCESS_EMAIL_DIR: "/srv/agent-settings" }, "/srv/agent-settings"],
    [{ ACCESS_EMAIL_DIR: ".access-email" }, "/work/project/.access-email"],
  ])("uses %j as the folder %s", (environment, expected) => {
    expect(settingsDirFor(environment, "/home/me", "/work/project")).toBe(expected);
  });
});
