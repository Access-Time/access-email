import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, test } from "vitest";
import { z } from "zod";

const run = promisify(execFile);
const root = fileURLToPath(new URL("..", import.meta.url));
const packSchema = z.array(
  z.object({ filename: z.string(), files: z.array(z.object({ path: z.string() })) }),
);
const manifestSchema = z.object({ version: z.string(), description: z.string() });

let work: string;
let home: string;
let bin: string;

beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), "access-email-package-"));
  home = join(work, "home");
  const project = join(work, "project");
  await mkdir(project);
  await writeFile(join(project, "package.json"), '{ "private": true }\n');
  const { stdout } = await run(
    "npm",
    ["pack", "--json", "--ignore-scripts", "--pack-destination", work],
    {
      cwd: root,
    },
  );
  const [pack] = packSchema.parse(JSON.parse(stdout));
  if (!pack) throw new Error("npm pack made no package.");
  await run("npm", ["install", "--no-audit", "--no-fund", join(work, pack.filename)], {
    cwd: project,
  });
  bin = join(project, "node_modules", ".bin", "access-email");
});

afterAll(async () => {
  await rm(work, { recursive: true, force: true });
});

function accessEmail(...argv: string[]) {
  const { ACCESS_EMAIL_DIR: _fromShell, ...environment } = process.env;
  return run(bin, argv, { env: { ...environment, HOME: home, USERPROFILE: home } });
}

test("the package holds the built command, the skill, and the documents only", async () => {
  const { stdout } = await run("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
    cwd: root,
  });
  const files = (packSchema.parse(JSON.parse(stdout))[0]?.files ?? []).map((file) => file.path);
  expect(files).toEqual(
    expect.arrayContaining([
      "package.json",
      "README.md",
      "LICENSE",
      "dist/main.js",
      "skills/access-email/SKILL.md",
    ]),
  );
  expect(files.filter((file) => !/^(dist|skills)\/|^[^/]+$/.test(file))).toEqual([]);
  expect(files.filter((file) => file.includes(".spec."))).toEqual([]);
});

test("the installed command prints the package version and description", async () => {
  const manifest = manifestSchema.parse(
    JSON.parse(await readFile(join(root, "package.json"), "utf8")),
  );
  const { stdout } = await accessEmail("--version");
  expect(stdout).toBe(`${manifest.version}\n`);
  const { stdout: help } = await accessEmail("--help");
  expect(help.replace(/\s+/g, " ")).toContain(manifest.description);
});

test("the installed command reads the settings in the home folder", async () => {
  const failure = await accessEmail("address", "qa").catch((error: unknown) => error);
  expect(failure).toMatchObject({ code: 1, stderr: expect.stringContaining("not set up") });

  await mkdir(join(home, ".access-email"), { recursive: true });
  await writeFile(
    join(home, ".access-email", "config.json"),
    JSON.stringify({ baseAddress: "agents@example.com" }),
  );
  const { stdout } = await accessEmail("address", "qa");
  expect(stdout).toBe("agents+qa@example.com\n");
});

test("the installed command reads the settings in ACCESS_EMAIL_DIR", async () => {
  const settingsDir = join(work, "project-settings");
  await mkdir(settingsDir, { recursive: true });
  await writeFile(
    join(settingsDir, "config.json"),
    JSON.stringify({ baseAddress: "local@example.com" }),
  );
  const { stdout } = await run(bin, ["address", "qa"], {
    env: { ...process.env, HOME: home, USERPROFILE: home, ACCESS_EMAIL_DIR: settingsDir },
  });
  expect(stdout).toBe("local+qa@example.com\n");
});

test("each command that the skill names exists", async () => {
  const skill = await readFile(join(root, "skills", "access-email", "SKILL.md"), "utf8");
  const { stdout: help } = await accessEmail("--help");
  const commands = new Set(
    [...help.matchAll(/^ {2}([a-z]+) /gm)].map((match) => match[1]).filter(Boolean),
  );
  const named = new Set(
    [...skill.matchAll(/(?:^|`)access-email ([a-z]+)\b/gm)]
      .map((match) => match[1])
      .filter(Boolean),
  );
  expect(named.size).toBeGreaterThan(3);
  for (const command of named) expect(commands).toContain(command);
});
