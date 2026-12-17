import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createFakeResend, fakeApiKey } from "../testing/fakeResend.js";
import { type CliDependencies, runCli } from "./program.js";
import { readApiKey, readBaseAddress, writeSettings } from "./settings.js";

const baseAddress = { local: "agents", domain: "example.com" };
const now = new Date("2026-12-16T12:00:00Z");
let root: string;
let settingsDir: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "access-email-cli-"));
  settingsDir = join(root, ".access-email");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function cli(options: { input?: string; ignoreToFilter?: boolean } = {}) {
  const resend = createFakeResend({ ignoreToFilter: options.ignoreToFilter ?? false });
  let stdout = "";
  let stderr = "";
  let time = now.getTime();
  const dependencies: CliDependencies = {
    version: "1.2.3",
    settingsDir,
    fetch: resend.fetch,
    clock: {
      now: () => new Date(time),
      sleep: async (milliseconds) => {
        time += milliseconds;
      },
    },
    randomId: () => "3f9a2c1d",
    stdout: { write: (text) => (stdout += text) },
    stderr: { write: (text) => (stderr += text) },
    interactive: false,
    prompts: {
      ask: async () => {
        throw new Error("No prompts in tests.");
      },
      askSecret: async () => {
        throw new Error("No prompts in tests.");
      },
    },
    readInput: async () => options.input ?? "",
  };
  return {
    resend,
    run: async (...argv: string[]) => {
      stdout = "";
      stderr = "";
      const exitCode = await runCli(argv, dependencies);
      return { exitCode, stdout, stderr };
    },
  };
}

async function setUp() {
  await writeSettings(settingsDir, { baseAddress, resendApiKey: fakeApiKey });
}

describe("help and version", () => {
  test("lists the commands", async () => {
    const result = await cli().run("--help");
    expect(result.exitCode).toBe(0);
    for (const command of ["setup", "new", "address", "list", "read", "wait"]) {
      expect(result.stdout).toMatch(new RegExp(`\\n  ${command}\\b`));
    }
  });

  test("prints the version", async () => {
    const result = await cli().run("--version");
    expect(result).toEqual({ exitCode: 0, stdout: "1.2.3\n", stderr: "" });
  });

  test("fails for an unknown command", async () => {
    const result = await cli().run("send");
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("unknown command 'send'");
  });
});

describe("before setup", () => {
  test.each([["address", "qa"], ["new"], ["list"], ["read", "id"], ["wait", "qa"]])(
    "%s tells the user to run setup",
    async (...argv) => {
      const result = await cli().run(...argv);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toMatch(
        /^error: access-email is not set up: .* Run `access-email setup`\.\n$/,
      );
    },
  );
});

describe("setup", () => {
  test("saves the base address and the key from the input", async () => {
    const { run } = cli({ input: `${fakeApiKey}\n` });
    const result = await run("setup", "--address", "Agents@Example.com");
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Saved the base address agents@example.com");
    expect(result.stdout).not.toContain(fakeApiKey);
    expect(await readBaseAddress(settingsDir)).toEqual(baseAddress);
    expect(await readApiKey(settingsDir)).toBe(fakeApiKey);
  });

  test("sends the version in the user agent", async () => {
    const { run, resend } = cli({ input: fakeApiKey });
    await run("setup", "--address", "agents@example.com");
    expect(resend.requests[0]?.headers.get("user-agent")).toBe("access-email/1.2.3");
  });
});

describe("addresses", () => {
  beforeEach(setUp);

  test("address prints the address of an alias", async () => {
    expect(await cli().run("address", "Signup")).toEqual({
      exitCode: 0,
      stdout: "agents+signup@example.com\n",
      stderr: "",
    });
  });

  test("address rejects an alias that is not valid", async () => {
    const result = await cli().run("address", "sign up");
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('error: "sign up" is not a valid alias.');
  });

  test("new prints a new address with the default prefix", async () => {
    expect((await cli().run("new")).stdout).toBe("agents+agent-3f9a2c1d@example.com\n");
  });

  test("new uses the prefix that it gets", async () => {
    expect((await cli().run("new", "signup")).stdout).toBe("agents+signup-3f9a2c1d@example.com\n");
  });
});

describe("list", () => {
  beforeEach(setUp);

  test("lists received email to the base address and its plus addresses, newest first", async () => {
    const { run, resend } = cli();
    const older = resend.receive({
      to: ["agents@example.com"],
      created_at: "2026-12-16T09:00:00Z",
    });
    resend.receive({ to: ["support@example.com"], created_at: "2026-12-16T09:30:00Z" });
    resend.receive({ to: ["agents+x@other.example.com"], created_at: "2026-12-16T09:45:00Z" });
    const newer = resend.receive({
      to: ["agents+b@example.com"],
      created_at: "2026-12-16T10:00:00Z",
      subject: "Newer",
    });

    const result = await run("list");

    expect(result.exitCode).toBe(0);
    expect(result.stdout.split("\n")).toEqual([
      `${newer.id}  2026-12-16T10:00:00.000Z  Sender <sender@example.com>  Newer`,
      `${older.id}  2026-12-16T09:00:00.000Z  Sender <sender@example.com>  Hello`,
      "",
    ]);
    expect(resend.requests[0]?.url.searchParams.get("to")).toBeNull();
    expect(resend.requests[0]?.url.searchParams.get("limit")).toBe("100");
  });

  test("shows at most --limit emails without an alias", async () => {
    const { run, resend } = cli();
    resend.receive({ to: ["agents+a@example.com"], created_at: "2026-12-16T09:00:00Z" });
    const newest = resend.receive({
      to: ["agents+b@example.com"],
      created_at: "2026-12-16T10:00:00Z",
    });

    const result = await run("list", "--limit", "1");

    expect(result.stdout).toBe(
      `${newest.id}  2026-12-16T10:00:00.000Z  Sender <sender@example.com>  Hello\n`,
    );
  });

  test.each([
    ["Cc", { cc: ["Agents <agents+qa@example.com>"] }],
    ["Bcc", { bcc: ["agents+qa@example.com"] }],
  ])("lists email that names a plus address only in %s", async (_place, fields) => {
    const { run, resend } = cli();
    const stored = resend.receive({
      to: ["team@elsewhere.example"],
      created_at: "2026-12-16T09:00:00Z",
      ...fields,
    });
    expect((await run("list")).stdout).toContain(stored.id);
  });

  test("lists only email to an alias, at most --limit emails", async () => {
    const { run, resend } = cli();
    resend.receive({ to: ["agents+qa@example.com"], created_at: "2026-12-16T09:00:00Z" });
    const newest = resend.receive({
      to: ["agents+qa@example.com"],
      created_at: "2026-12-16T09:30:00Z",
    });
    resend.receive({ to: ["agents+other@example.com"], created_at: "2026-12-16T10:00:00Z" });

    const result = await run("list", "QA", "--limit", "1");

    expect(result.stdout).toBe(
      `${newest.id}  2026-12-16T09:30:00.000Z  Sender <sender@example.com>  Hello\n`,
    );
    expect(resend.requests[0]?.url.searchParams.get("to")).toBe(
      "agents+qa@example.com,agents+QA@example.com",
    );
    expect(resend.requests[0]?.url.searchParams.get("limit")).toBe("100");
  });

  test("lists only email to the alias, even when Resend does not filter the recipients", async () => {
    const { run, resend } = cli({ ignoreToFilter: true });
    const wanted = resend.receive({
      to: ["agents+qa@example.com"],
      created_at: "2026-12-16T09:00:00Z",
    });
    resend.receive({ to: ["agents+other@example.com"], created_at: "2026-12-16T10:00:00Z" });
    resend.receive({ to: ["support@example.com"], created_at: "2026-12-16T11:00:00Z" });

    const result = await run("list", "qa");

    expect(result.stdout).toBe(
      `${wanted.id}  2026-12-16T09:00:00.000Z  Sender <sender@example.com>  Hello\n`,
    );
  });

  test("finds email that the sender addressed with the typed letter case", async () => {
    const { run, resend } = cli();
    const stored = resend.receive({
      to: ["agents+QA-Bot@example.com"],
      created_at: "2026-12-16T09:00:00Z",
    });
    expect((await run("list", "QA-Bot")).stdout).toContain(stored.id);
    expect((await run("list", "qa-bot")).stdout).toBe("No email to agents+qa-bot@example.com.\n");
  });

  test("tells when there is no email", async () => {
    expect((await cli().run("list", "qa")).stdout).toBe("No email to agents+qa@example.com.\n");
    expect((await cli().run("list")).stdout).toBe(
      "No email to agents@example.com or its plus addresses.\n",
    );
  });

  test("prints JSON", async () => {
    const { run, resend } = cli();
    const stored = resend.receive({
      to: ["agents+qa@example.com"],
      created_at: "2026-12-16T09:00:00Z",
    });
    const emails = JSON.parse((await run("list", "--json")).stdout);
    expect(emails).toEqual([
      {
        id: stored.id,
        receivedAt: "2026-12-16T09:00:00.000Z",
        from: "Sender <sender@example.com>",
        to: ["agents+qa@example.com"],
        cc: [],
        bcc: [],
        subject: "Hello",
        attachments: [],
      },
    ]);
  });

  test("escapes in JSON the control characters that JSON allows raw", async () => {
    const { run, resend } = cli();
    const subject = ["A", 0x7f, "B", 0x9b, "2J", 0x2028, "C", 0x2029]
      .map((part) => (typeof part === "number" ? String.fromCharCode(part) : part))
      .join("");
    resend.receive({ to: ["agents+qa@example.com"], created_at: "2026-12-16T09:00:00Z", subject });

    const { stdout } = await run("list", "--json");

    expect(stdout).toContain(String.raw`"subject": "A\u007fB\u009b2J\u2028C\u2029"`);
    expect(JSON.parse(stdout)[0].subject).toBe(subject);
  });

  test("lists only email to the base address when it gets the base address", async () => {
    const { run, resend } = cli();
    resend.receive({ to: ["agents@example.com"], created_at: "2026-12-16T09:00:00Z" });
    resend.receive({ to: ["agents+qa@example.com"], created_at: "2026-12-16T10:00:00Z" });

    const result = await run("list", "Agents@example.com");

    expect(result.stdout.trim().split("\n")).toHaveLength(1);
    expect(resend.requests[0]?.url.searchParams.get("to")).toBe(
      "agents@example.com,Agents@example.com",
    );
  });

  test("rejects an address that is not the base address or a plus address of it", async () => {
    const { run, resend } = cli();
    const result = await run("list", "support@example.com");
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(
      'error: "support@example.com" is not agents@example.com or a plus address of it.',
    );
    expect(resend.requests).toHaveLength(0);
  });

  test.each(["0", "101", "ten", "1.5"])("rejects the limit %j", async (limit) => {
    const { run, resend } = cli();
    const result = await run("list", "--limit", limit);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("is not a valid limit");
    expect(resend.requests).toHaveLength(0);
  });
});

describe("read", () => {
  beforeEach(setUp);

  test("prints the headers and the plain-text body", async () => {
    const { run, resend } = cli();
    const stored = resend.receive({
      to: ["agents+qa@example.com"],
      created_at: "2026-12-16T09:00:00Z",
      subject: "Your code",
      text: "Your code is 123456.",
    });

    const result = await run("read", stored.id);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe(
      `ID: ${stored.id}\nReceived: 2026-12-16T09:00:00.000Z\nFrom: Sender <sender@example.com>\nTo: agents+qa@example.com\nSubject: Your code\n\nYour code is 123456.\n`,
    );
  });

  test("prints the HTML body", async () => {
    const { run, resend } = cli();
    const stored = resend.receive({
      to: ["agents+qa@example.com"],
      created_at: "2026-12-16T09:00:00Z",
    });
    expect((await run("read", stored.id, "--html")).stdout).toMatch(/\n\n<p>Hello there.<\/p>\n$/);
  });

  test("prints JSON with both bodies", async () => {
    const { run, resend } = cli();
    const stored = resend.receive({
      to: ["agents+qa@example.com"],
      created_at: "2026-12-16T09:00:00Z",
    });
    expect(JSON.parse((await run("read", stored.id, "--json")).stdout)).toMatchObject({
      id: stored.id,
      text: "Hello there.",
      html: "<p>Hello there.</p>",
    });
  });

  test("refuses email that was not sent to the base address or a plus address of it", async () => {
    const { run, resend } = cli();
    const stored = resend.receive({
      to: ["support@example.com"],
      created_at: "2026-12-16T09:00:00Z",
      text: "Private",
    });

    const result = await run("read", stored.id);

    expect(result).toEqual({
      exitCode: 1,
      stdout: "",
      stderr: `error: The email ${stored.id} was not sent to agents@example.com or one of its plus addresses. Find the ID with \`access-email list\`.\n`,
    });
  });

  test.each([
    ["Cc", { cc: ["Agents <agents+qa@example.com>"] }],
    ["the Received header", { received_for: ["agents+qa@example.com"] }],
  ])("prints email that names a plus address only in %s", async (_place, fields) => {
    const { run, resend } = cli();
    const stored = resend.receive({
      to: ["team@elsewhere.example"],
      received_for: ["team@elsewhere.example"],
      created_at: "2026-12-16T09:00:00Z",
      ...fields,
    });
    const result = await run("read", stored.id);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toMatch(/\n\nHello there\.\n$/);
  });

  test("fails for an unknown ID", async () => {
    const result = await cli().run("read", "missing");
    expect(result).toEqual({
      exitCode: 1,
      stdout: "",
      stderr:
        "error: Resend has no received email with the ID missing. Find the ID with `access-email list`.\n",
    });
  });
});

describe("wait", () => {
  beforeEach(setUp);

  test("prints the newest email to the alias from the last 10 minutes", async () => {
    const { run, resend } = cli();
    resend.receive({
      to: ["agents+qa@example.com"],
      created_at: "2026-12-16T11:49:00Z",
      text: "Old",
    });
    resend.receive({
      to: ["agents+qa@example.com"],
      created_at: "2026-12-16T11:59:00Z",
      text: "New",
    });

    const result = await run("wait", "qa");

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe("Waiting up to 60 seconds for email to agents+qa@example.com...\n");
    expect(result.stdout).toMatch(/\n\nNew\n$/);
  });

  test("finds email that the sender addressed with the typed letter case", async () => {
    const { run, resend } = cli();
    resend.receive({
      to: ["agents+QA-Bot@example.com"],
      created_at: "2026-12-16T11:59:00Z",
      text: "Typed case",
    });

    const result = await run("wait", "QA-Bot");

    expect(result.stderr).toBe(
      "Waiting up to 60 seconds for email to agents+qa-bot@example.com or agents+QA-Bot@example.com...\n",
    );
    expect(result.stdout).toMatch(/\n\nTyped case\n$/);
  });

  test("accepts a full plus address", async () => {
    const { run, resend } = cli();
    resend.receive({
      to: ["agents+qa@example.com"],
      created_at: "2026-12-16T11:59:00Z",
      text: "Full address",
    });

    const result = await run("wait", "agents+qa@example.com");

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toMatch(/\n\nFull address\n$/);
  });

  test("rejects an address that is not the base address or a plus address of it", async () => {
    const { run, resend } = cli();
    const result = await run("wait", "qa@example.com");
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(
      'error: "qa@example.com" is not agents@example.com or a plus address of it.',
    );
    expect(resend.requests).toHaveLength(0);
  });

  test("uses --since, --from, and --subject", async () => {
    const { run, resend } = cli();
    resend.receive({
      to: ["agents+qa@example.com"],
      created_at: "2026-12-16T11:00:00Z",
      from: "Shop <orders@shop.example>",
      subject: "Order 42",
      text: "Wanted",
    });
    resend.receive({ to: ["agents+qa@example.com"], created_at: "2026-12-16T11:30:00Z" });

    const result = await run("wait", "qa", "--since", "2h", "--from", "shop", "--subject", "order");

    expect(result.stdout).toMatch(/\n\nWanted\n$/);
  });

  test("fails after the timeout", async () => {
    const result = await cli().run("wait", "qa", "--timeout", "4s");
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(
      "error: No email to agents+qa@example.com arrived after 2026-12-16T11:50:00.000Z in 4 seconds of waiting. To see recent email to this address, run `access-email list qa`.",
    );
  });

  test("names the alias as typed in the next step after a timeout", async () => {
    const { run, resend } = cli();
    resend.receive({
      to: ["agents+QA@example.com"],
      created_at: "2026-12-16T11:59:00Z",
      subject: "Welcome",
    });

    const result = await run("wait", " QA ", "--subject", "code", "--timeout", "2s");
    expect(result.stderr).toMatch(
      /To see recent email to this address, run `access-email list QA`\.\n$/,
    );

    expect((await run("list", "QA")).stdout).toContain("Welcome");
  });

  test.each([
    [["--since", "yesterday"], '"yesterday" is not a valid time.'],
    [["--timeout", "5 minutes"], '"5 minutes" is not a valid duration.'],
  ])("rejects %j before it calls Resend", async (options, message) => {
    const { run, resend } = cli();
    const result = await run("wait", "qa", ...options);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(message);
    expect(resend.requests).toHaveLength(0);
  });
});
