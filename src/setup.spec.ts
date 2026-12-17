import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createFakeResend, fakeApiKey } from "../testing/fakeResend.js";
import { createResendApi } from "./resendApi.js";
import { readApiKey, readBaseAddress, writeSettings } from "./settings.js";
import { type SetupDependencies, setup } from "./setup.js";

let root: string;
let settingsDir: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "access-email-setup-"));
  settingsDir = join(root, ".access-email");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function dependencies(overrides: {
  interactive?: boolean;
  answers?: string[];
  secrets?: string[];
  input?: string;
}) {
  const resend = createFakeResend();
  const questions: string[] = [];
  let printed = "";
  const answers = [...(overrides.answers ?? [])];
  const secrets = [...(overrides.secrets ?? [])];
  const value: SetupDependencies = {
    settingsDir,
    interactive: overrides.interactive ?? true,
    prompts: {
      ask: async (question) => {
        questions.push(question);
        return answers.shift() ?? "";
      },
      askSecret: async (question) => {
        questions.push(question);
        return secrets.shift() ?? "";
      },
    },
    readInput: async () => overrides.input ?? "",
    verifyApiKey: async (apiKey) => {
      const api = createResendApi({ apiKey, fetch: resend.fetch, userAgent: "test" });
      await api.listReceivedEmails({ limit: 1 });
    },
    print: (text) => {
      printed += text;
    },
  };
  return { value, resend, questions, printed: () => printed };
}

const agents = { local: "agents", domain: "example.com" };

test("asks for the base address and the key, checks the key, and saves both", async () => {
  const deps = dependencies({ answers: ["Agents@Example.com"], secrets: [fakeApiKey] });

  await setup({}, deps.value);

  expect(deps.questions).toEqual([
    "Base address in Resend, such as agents@example.com: ",
    "Resend API key with full access: ",
  ]);
  expect(deps.resend.requests).toHaveLength(1);
  expect(await readBaseAddress(settingsDir)).toEqual(agents);
  expect(await readApiKey(settingsDir)).toBe(fakeApiKey);
  expect(deps.printed()).toContain("Saved the base address agents@example.com in");
  expect(deps.printed()).toContain(`Saved the API key in ${join(settingsDir, "credentials.json")}`);
  expect(deps.printed()).not.toContain(fakeApiKey);
});

test("uses the --address option without asking for the base address", async () => {
  const deps = dependencies({ secrets: [fakeApiKey] });
  await setup({ address: "bots@inbound.example.org" }, deps.value);
  expect(deps.questions).toEqual(["Resend API key with full access: "]);
  expect(await readBaseAddress(settingsDir)).toEqual({
    local: "bots",
    domain: "inbound.example.org",
  });
});

test("keeps the saved base address and key when the user presses Enter", async () => {
  await writeSettings(settingsDir, { baseAddress: agents, resendApiKey: fakeApiKey });
  const deps = dependencies({ answers: [""], secrets: [""] });

  await setup({}, deps.value);

  expect(deps.questions).toEqual([
    "Base address in Resend, such as agents@example.com [agents@example.com]: ",
    "Resend API key with full access (press Enter to keep the saved key): ",
  ]);
  expect(await readBaseAddress(settingsDir)).toEqual(agents);
  expect(await readApiKey(settingsDir)).toBe(fakeApiKey);
});

test("rejects an empty base address when none is saved", async () => {
  const deps = dependencies({ answers: [""], secrets: [fakeApiKey] });
  await expect(setup({}, deps.value)).rejects.toThrow(
    "Setup needs a base address. Nothing was saved.",
  );
  expect(deps.questions).toHaveLength(1);
});

test("rejects an empty key when no key is saved", async () => {
  const deps = dependencies({ answers: ["agents@example.com"], secrets: [""] });
  await expect(setup({}, deps.value)).rejects.toThrow("Setup needs a Resend API key.");
});

test.each(["example.com", "agents+tag@example.com"])(
  "rejects the base address %j before it asks for the key",
  async (answer) => {
    const deps = dependencies({ answers: [answer], secrets: [fakeApiKey] });
    await expect(setup({}, deps.value)).rejects.toThrow("The base address is not valid.");
    expect(deps.questions).toHaveLength(1);
  },
);

test("saves nothing when Resend rejects the key", async () => {
  const deps = dependencies({ answers: ["agents@example.com"], secrets: ["re_wrong_key"] });

  const error = await setup({}, deps.value).catch((caught: unknown) => caught);

  expect(String(error)).toContain("Setup saved nothing. Resend rejected the API key.");
  expect(String(error)).not.toContain("re_wrong_key");
  await expect(readdir(settingsDir)).rejects.toMatchObject({ code: "ENOENT" });
});

test("saves nothing when the key can only send email", async () => {
  const deps = dependencies({ answers: ["agents@example.com"], secrets: [fakeApiKey] });
  deps.resend.failNext(401, { statusCode: 401, name: "restricted_api_key" });
  await expect(setup({}, deps.value)).rejects.toThrow("needs a full access key");
  await expect(readdir(settingsDir)).rejects.toMatchObject({ code: "ENOENT" });
});

test("reads the key from the input when the input is not a terminal", async () => {
  const deps = dependencies({ interactive: false, input: `${fakeApiKey}\n` });
  await setup({ address: "agents@example.com" }, deps.value);
  expect(deps.questions).toEqual([]);
  expect(await readApiKey(settingsDir)).toBe(fakeApiKey);
});

test("needs --address when the input is not a terminal", async () => {
  const deps = dependencies({ interactive: false, input: fakeApiKey });
  await expect(setup({}, deps.value)).rejects.toThrow(
    "Give the base address with --address when the input is not a terminal.",
  );
});

test("needs the key on the input when the input is not a terminal", async () => {
  const deps = dependencies({ interactive: false, input: " \n" });
  await expect(setup({ address: "agents@example.com" }, deps.value)).rejects.toThrow(
    "Give the Resend API key on the standard input",
  );
});
