// PreToolUse hook for the write tools. Asks the awesome-seo CLI (npm package @karailker/awesome-seo-core) whether an
// approved, unexpired proposal exists for this exact payload.
//
// Fails closed. Exit 0 allows the call. Exit 2 blocks it. Any other result of the check (npx missing, no network,
// a crash, a timeout) is turned into a block, because Claude Code treats other exit codes as non-blocking.
//
// AWESOME_SEO_CLI overrides the command (used by tests and local development).
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const CLI = process.env.AWESOME_SEO_CLI || "npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo";
const TIMEOUT_MS = 50_000; // below Claude Code's hook timeout, so a hung check blocks here instead of being dropped

try {
  // A shell is needed because npx is a .cmd file on Windows. The command line is fixed; the payload goes to stdin only.
  const r = spawnSync(`${CLI} approval check-hook`, { shell: true, input: readFileSync(0), encoding: "utf8", timeout: TIMEOUT_MS });
  if (r.status === 0) process.exitCode = 0;
  else {
    process.stderr.write(r.status === 2 ? r.stderr : `Blocked: approval check could not run (exit ${r.status ?? r.signal}). ${r.error?.message ?? r.stderr}\n`);
    process.exitCode = 2;
  }
} catch (err) {
  process.stderr.write(`Blocked: approval check could not run (${err.message}).\n`);
  process.exitCode = 2;
}
