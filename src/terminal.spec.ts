import { PassThrough, Readable } from "node:stream";
import { expect, test } from "vitest";
import { createTerminalPrompts, readAll } from "./terminal.js";

function setup() {
  const input = new PassThrough();
  const output = new PassThrough();
  let written = "";
  output.on("data", (chunk: Buffer) => {
    written += chunk.toString();
  });
  return { input, prompts: createTerminalPrompts(input, output), written: () => written };
}

test("shows the question and the typed answer", async () => {
  const { input, prompts, written } = setup();
  const answer = prompts.ask("Base address: ");
  input.write("agents@example.com\r");
  expect(await answer).toBe("agents@example.com");
  expect(written()).toContain("Base address: ");
  expect(written()).toContain("agents@example.com");
});

test("shows the question but hides a secret answer", async () => {
  const { input, prompts, written } = setup();
  const answer = prompts.askSecret("Resend API key: ");
  input.write("re_hidden_secret\r");
  expect(await answer).toBe("re_hidden_secret");
  expect(written()).toContain("Resend API key: ");
  expect(written()).not.toContain("re_hidden");
});

test("trims the answer", async () => {
  const { input, prompts } = setup();
  const answer = prompts.askSecret("Key: ");
  input.write("  re_key  \r");
  expect(await answer).toBe("re_key");
});

test("cancels on Ctrl+C", async () => {
  const { input, prompts } = setup();
  const answer = prompts.askSecret("Key: ");
  input.write("re_partial\u0003");
  await expect(answer).rejects.toThrow("Setup was cancelled. Nothing was saved.");
});

test("asks two questions one after the other on the same input", async () => {
  const { input, prompts } = setup();
  const address = prompts.ask("Base address: ");
  input.write("agents@example.com\r");
  expect(await address).toBe("agents@example.com");
  const key = prompts.askSecret("Key: ");
  input.write("re_key\r");
  expect(await key).toBe("re_key");
});

test("reads all of the input", async () => {
  expect(await readAll(Readable.from([Buffer.from("re_"), "key\n"]))).toBe("re_key\n");
});
