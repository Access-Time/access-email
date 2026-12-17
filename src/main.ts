#!/usr/bin/env node
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { runCli } from "./program.js";
import { settingsDirFor } from "./settings.js";
import { createTerminalPrompts, readAll } from "./terminal.js";

const packageJson = z
  .object({ version: z.string() })
  .parse(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")));

process.exitCode = await runCli(process.argv.slice(2), {
  version: packageJson.version,
  settingsDir: settingsDirFor(process.env, homedir(), process.cwd()),
  fetch: (input, init) => fetch(input, init),
  clock: { now: () => new Date(), sleep: (milliseconds) => sleep(milliseconds) },
  randomId: () => randomBytes(4).toString("hex"),
  stdout: process.stdout,
  stderr: process.stderr,
  interactive: process.stdin.isTTY === true,
  prompts: createTerminalPrompts(process.stdin, process.stdout),
  readInput: () => readAll(process.stdin),
});
