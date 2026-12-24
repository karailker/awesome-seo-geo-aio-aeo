// Changes single names in the project's .env. The file holds secrets, so it is written atomically with mode 600, and
// never into a git repository that would let it be committed.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

// Older names for the same setting; changing the setting drops them too.
const ALSO: Record<string, string> = { GOOGLE_SERVICE_ACCOUNT_KEY_FILE: "GOOGLE_APPLICATION_CREDENTIALS" };

function insideGitRepo(dir: string): boolean {
  return existsSync(join(dir, ".git")) || (dirname(dir) !== dir && insideGitRepo(dirname(dir)));
}

function assertNotCommittable(path: string): void {
  if (!insideGitRepo(dirname(path))) return;
  const ignored = spawnSync("git", ["-C", dirname(path), "check-ignore", "-q", basename(path)]).status === 0;
  if (!ignored) throw new Error(`${path} is not ignored by git, so a key written there could be committed. Add it to .gitignore, then run this again.`);
}

// null removes the name.
export function updateEnvFile(envFile: string, changes: Record<string, string | null>): void {
  const exists = existsSync(envFile);
  // A new .env hides what the shell exports from the servers, so none is made only to remove names.
  if (!exists && Object.values(changes).every((value) => value === null)) return;
  const path = exists ? realpathSync(envFile) : resolve(envFile);
  for (const [name, value] of Object.entries(changes)) {
    if (value !== null && /[\r\n]/.test(value)) throw new Error(`The value for ${name} has a line break.`);
  }
  assertNotCommittable(path);
  const lines = existsSync(path) ? readFileSync(path, "utf8").replace(/\n$/, "").split("\n") : [];
  const assigned = (line: string): string | undefined => line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/)?.[1];
  let kept = lines;
  for (const [name, value] of Object.entries(changes)) {
    const at = kept.findIndex((l) => assigned(l) === name);
    const names = [name, ALSO[name]].filter(Boolean);
    const line = value === null ? [] : [`${name}=${value}`];
    // The new line takes the first one's place; every other line for this setting goes.
    kept = kept.flatMap((l, i) => (i === at ? line : names.includes(assigned(l)) ? [] : [l]));
    if (at < 0) kept = [...kept, ...line];
  }
  const temp = `${path}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    writeFileSync(temp, kept.length ? `${kept.join("\n")}\n` : "", { mode: 0o600, flag: "wx" });
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}
