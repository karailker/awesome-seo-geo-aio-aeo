import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openStore, upsertSite, type Store } from "../db/store.js";
import { ingestCrawlJsonl } from "./crawl.js";

const base = JSON.parse(readFileSync(new URL("../../tests/fixtures/crawl/site-run.jsonl", import.meta.url), "utf8").split("\n")[0] as string);
const SITE_ID = "site-1";

const line = (path: string, over: Record<string, unknown> = {}) =>
  JSON.stringify({ ...base, run_id: "run-1", url: `https://example.com/${path}`, fetched_at: "2026-12-24T10:00:00.000Z", errors: [], ...over });
const unfinished = (path: string, code: string) =>
  line(path, { status: null, title: null, errors: [{ code, message: code, retryable: true }] });

let dir: string;
let store: Store;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "core-resume-"));
  store = openStore(join(dir, "crawl.sqlite"));
  upsertSite(store, { id: SITE_ID, name: "Example", canonicalOrigin: "https://example.com", sitemapUrl: null, urlCap: 500, createdAt: "2026-12-24T09:00:00.000Z" });
});

afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const results = () =>
  store.sqlite.prepare("SELECT r.id AS id, p.url AS url, r.status AS status FROM crawl_results r JOIN pages p ON p.id = r.page_id ORDER BY p.url").all() as {
    id: string; url: string; status: number | null;
  }[];
const run = () => store.sqlite.prepare("SELECT url_count AS urls, status, finished_at AS finished FROM crawl_runs").get();

describe("ingesting a resumed run", () => {
  it("adds the missing URLs and fills the unfinished rows, keeping their ids", () => {
    ingestCrawlJsonl(store, SITE_ID, [line("a", { status: 200 }), unfinished("b", "RATE_LIMITED")].join("\n"), null);
    const before = results();

    const second = ingestCrawlJsonl(
      store,
      SITE_ID,
      [line("a", { status: 500 }), line("b", { status: 200 }), line("c", { status: 200, fetched_at: "2026-12-24T11:00:00.000Z" })].join("\n"),
      null,
    );

    expect(second).toMatchObject({ ingested: 2, alreadyIngested: false });
    expect(results().map((r) => [r.url, r.status])).toEqual([
      ["https://example.com/a", 200], // a finished row is never overwritten
      ["https://example.com/b", 200],
      ["https://example.com/c", 200],
    ]);
    expect(results().slice(0, 2).map((r) => r.id)).toEqual(before.map((r) => r.id));
    expect(run()).toEqual({ urls: 3, status: "completed", finished: "2026-12-24T11:00:00.000Z" });
  });

  it("changes nothing when the file holds nothing new", () => {
    const file = [line("a", { status: 200 }), unfinished("b", "NOT_REQUESTED")].join("\n");
    ingestCrawlJsonl(store, SITE_ID, file, null);

    expect(ingestCrawlJsonl(store, SITE_ID, file, null)).toMatchObject({ ingested: 0, alreadyIngested: true });
    expect(run()).toMatchObject({ urls: 2, status: "partial" });
  });
});
