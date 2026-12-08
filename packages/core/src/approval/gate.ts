// The approval check inside the write tools. The plugin hook asks first; this asks again in the server itself, so a
// server added without the plugin (or without its hook) still cannot write without an approved proposal.
// It fails closed: no database, an unreadable one or any error blocks the write.
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { openStore } from "../db/store.js";
import { findExecutable, type ActionType, type Payload } from "./engine.js";

// The project folder is where the project's .env is (set by the plugin), else the working directory.
function approvalDbPath(env: NodeJS.ProcessEnv): string {
  const project = env.AWESOME_SEO_ENV_FILE ? dirname(env.AWESOME_SEO_ENV_FILE) : process.cwd();
  return resolve(project, env.AWESOME_SEO_DB ?? "data/awesome-seo.sqlite");
}

function blockedReason(input: { actionType: ActionType; target: string; payload: Payload }, env: NodeJS.ProcessEnv): string | null {
  const path = approvalDbPath(env);
  if (!existsSync(path)) return "no approval database found for this project (set AWESOME_SEO_DB to its path)";
  try {
    const store = openStore(path);
    try {
      const result = findExecutable(store, input);
      return result.ok ? null : result.reason;
    } finally {
      store.close();
    }
  } catch {
    return "the approval database could not be read";
  }
}

export async function gatedWrite<T>(
  input: { actionType: ActionType; target: string; payload: Payload },
  run: () => Promise<T>,
  env: NodeJS.ProcessEnv = process.env,
) {
  const reason = blockedReason(input, env);
  if (reason === null) return run();
  return {
    ok: false as const,
    source: "approval",
    collectedAt: new Date().toISOString(),
    warnings: [],
    errors: [{ code: "PERMISSION_DENIED", message: `Blocked by approval gate: ${reason}. Nothing was sent.`, retryable: false }],
  };
}
