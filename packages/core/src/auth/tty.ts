// Questions on a real terminal. Secrets are typed without echo, and only there: never through a pipe or a chat.
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import type { Prompter } from "./flows.js";

export const hasTerminal = (): boolean => Boolean(process.stdin.isTTY && process.stdout.isTTY);

async function read(question: string, hidden: boolean): Promise<string> {
  let muted = false;
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!muted) process.stdout.write(chunk);
      done();
    },
  });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  rl.on("SIGINT", () => process.exit(130));
  try {
    const answer = rl.question(question);
    muted = hidden;
    return await answer;
  } finally {
    rl.close();
    if (hidden) process.stdout.write("\n");
  }
}

export const terminalPrompter: Prompter = {
  ask: (question) => read(question, false),
  secret: (question) => read(question, true),
  say: (line) => console.log(line),
};
