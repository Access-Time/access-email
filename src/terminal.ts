import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { CliError } from "./cliError.js";

export interface Prompts {
  ask(question: string): Promise<string>;
  askSecret(question: string): Promise<string>;
}

export function createTerminalPrompts(
  input: NodeJS.ReadableStream,
  output: NodeJS.WritableStream,
): Prompts {
  async function question(text: string, hidden: boolean): Promise<string> {
    let muted = false;
    const echo = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        if (!muted) output.write(chunk);
        callback();
      },
    });
    const lines = createInterface({ input, output: echo, terminal: true });
    const cancel = new AbortController();
    lines.on("SIGINT", () => cancel.abort());
    try {
      if (!hidden) return (await lines.question(text, { signal: cancel.signal })).trim();
      output.write(text);
      muted = true;
      const answer = await lines.question("", { signal: cancel.signal });
      muted = false;
      output.write("\n");
      return answer.trim();
    } catch (error) {
      if (cancel.signal.aborted) throw new CliError("Setup was cancelled. Nothing was saved.");
      throw error;
    } finally {
      lines.close();
    }
  }

  return {
    ask: (text) => question(text, false),
    askSecret: (text) => question(text, true),
  };
}

export async function readAll(input: AsyncIterable<string | Buffer>): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of input) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}
