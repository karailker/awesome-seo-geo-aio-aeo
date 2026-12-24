import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { updateEnvFile } from "./env-file.js";

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "env-file-"));
  file = join(dir, ".env");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const read = () => readFileSync(file, "utf8");

describe("updateEnvFile", () => {
  it("replaces one value and keeps every other line", () => {
    writeFileSync(file, "# keys\nBING_WEBMASTER_API_KEY=old\nOTHER=1\n");

    updateEnvFile(file, { BING_WEBMASTER_API_KEY: "new" });

    expect(read()).toBe("# keys\nBING_WEBMASTER_API_KEY=new\nOTHER=1\n");
  });

  it("creates a private file and leaves no temporary file behind", () => {
    updateEnvFile(file, { CRUX_API_KEY: "k" });

    expect(read()).toBe("CRUX_API_KEY=k\n");
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readdirSync(dir)).toEqual([".env"]);
  });

  it("removes a name, including an exported line and the alias of the key file", () => {
    writeFileSync(file, "export GOOGLE_APPLICATION_CREDENTIALS=/a.json\nGOOGLE_SERVICE_ACCOUNT_KEY_FILE=/b.json\nKEEP=1\n");

    updateEnvFile(file, { GOOGLE_SERVICE_ACCOUNT_KEY_FILE: null });

    expect(read()).toBe("KEEP=1\n");
  });

  it("does not create a file just to remove names from it", () => {
    updateEnvFile(file, { CRUX_API_KEY: null });

    expect(readdirSync(dir)).toEqual([]);
  });

  it("refuses a value that would add a second line", () => {
    expect(() => updateEnvFile(file, { CRUX_API_KEY: "a\nEVIL=1" })).toThrow(/line break/);
  });

  it("refuses to write a secret into a git repository that does not ignore the file", () => {
    spawnSync("git", ["init", "-q", dir]);

    expect(() => updateEnvFile(file, { CRUX_API_KEY: "k" })).toThrow(/not ignored by git/);

    writeFileSync(join(dir, ".gitignore"), ".env\n");
    updateEnvFile(file, { CRUX_API_KEY: "k" });
    expect(read()).toBe("CRUX_API_KEY=k\n");
  });
});
