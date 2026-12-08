import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openStore, upsertSite } from "../db/store.js";
import { approveProposal, createProposal, findExecutable } from "./engine.js";
import { gatedWrite } from "./gate.js";

const payload = { site: "sc-domain:example.com", feedpath: "https://example.com/sitemap.xml" };
let dir: string;
let env: NodeJS.ProcessEnv;
const dbFile = () => join(dir, "data", "awesome-seo.sqlite");

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "core-gate-"));
  // How the plugin starts a server: it points at the project's .env, and the database is under the same folder.
  env = { AWESOME_SEO_ENV_FILE: join(dir, ".env") };
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function approve(approved: boolean): void {
  mkdirSync(join(dir, "data"), { recursive: true });
  const store = openStore(dbFile());
  upsertSite(store, { id: "s1", name: "Example", canonicalOrigin: "https://example.com", sitemapUrl: null, urlCap: 500, createdAt: new Date().toISOString() });
  const p = createProposal(store, { siteId: "s1", actionType: "gsc_submit_sitemap", target: payload.site, description: "d", payload });
  if (approved) approveProposal(store, p.id);
  store.close();
}

const call = async (input: Record<string, unknown> = payload) => {
  const run = vi.fn(async () => ({ ok: true }));
  const result = await gatedWrite({ actionType: "gsc_submit_sitemap", target: String(input.site), payload: input }, run, env);
  return { run, result };
};

describe("gatedWrite", () => {
  it("runs the write when an approved proposal matches the payload", async () => {
    approve(true);

    const { run, result } = await call();

    expect(run).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ ok: true });
  });

  it("does not run for a pending proposal or a changed payload", async () => {
    approve(false);
    const pending = await call();
    expect(pending.run).not.toHaveBeenCalled();

    approve(true);
    const changed = await call({ ...payload, feedpath: "https://example.com/other.xml" });
    expect(changed.run).not.toHaveBeenCalled();
    expect(changed.result).toMatchObject({ ok: false, errors: [{ code: "PERMISSION_DENIED" }] });
  });

  it("lets an approval be used for one write only", async () => {
    approve(true);

    const first = await call();
    const second = await call();

    expect(first.run).toHaveBeenCalledTimes(1);
    expect(second.run).not.toHaveBeenCalled();
    expect(second.result).toMatchObject({ ok: false, errors: [{ code: "PERMISSION_DENIED" }] });
    const store = openStore(dbFile());
    expect(findExecutable(store, { actionType: "gsc_submit_sitemap", target: payload.site, payload }).ok).toBe(false); // the hook sees it too
    store.close();
  });

  it("does not give a used approval back when the write throws", async () => {
    approve(true);
    const input = { actionType: "gsc_submit_sitemap" as const, target: payload.site, payload };

    await expect(gatedWrite(input, async () => Promise.reject(new Error("network")), env)).rejects.toThrow("network");

    expect((await call()).run).not.toHaveBeenCalled();
  });

  it("blocks, and creates nothing, when there is no database", async () => {
    const { run, result } = await call();

    expect(run).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: false });
    expect(existsSync(dbFile())).toBe(false);
  });

  it("blocks when the database cannot be read", async () => {
    mkdirSync(join(dir, "data"), { recursive: true });
    writeFileSync(dbFile(), "not a database, only text that is long enough to be rejected by sqlite as a header");

    const { run, result } = await call();

    expect(run).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: false });
  });
});
