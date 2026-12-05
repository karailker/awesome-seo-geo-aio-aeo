import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openStore, upsertSite, type Store } from "./db/store.js";
import { ingestCrawlJsonl } from "./ingest/crawl.js";
import { ingestSitemapJsonl } from "./ingest/sitemap.js";
import { buildCrawlDiff } from "./report/diff.js";
import { buildTechnicalAudit } from "./report/technical-audit.js";

const ORIGIN = "https://example.com";
let dir: string;
let store: Store;

const line = (run: string, path: string, over: Record<string, unknown> = {}) =>
  JSON.stringify({
    run_id: run, fetched_at: "2026-11-05T10:00:00.000Z", url: ORIGIN + path, status: 200, final_url: ORIGIN + path, redirect_chain: [],
    content_type: "text/html", title: path, meta_description: "d", canonical: ORIGIN + path, lang: "en", hreflang: [],
    headings: [{ level: 1, text: "H" }], word_count: 400, content_hash: "sha256:x", structured_data: [], robots_allowed: true,
    raw_html_path: null, errors: [], signals: { viewport: true, links: [] }, ...over,
  });
const limited = (run: string, path: string, status: number | null, code: string) =>
  line(run, path, { status, title: null, canonical: null, headings: [], word_count: null, signals: null, errors: [{ code, message: code, retryable: true }] });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "core-nc-"));
  store = openStore(join(dir, "n.sqlite"));
  upsertSite(store, { id: "s", name: "Example", canonicalOrigin: ORIGIN, sitemapUrl: null, urlCap: 500, createdAt: "2026-11-05T09:00:00.000Z" });
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("rate-limited and unrequested URLs", () => {
  it("are missing data, not error statuses, and withhold the score when they dominate", () => {
    ingestCrawlJsonl(store, "s", [line("r", "/"), limited("r", "/a", 429, "RATE_LIMITED"), limited("r", "/b", null, "NOT_REQUESTED")].join("\n"), null);

    const { report, facts, basis } = buildTechnicalAudit(store, { siteId: "s", origin: ORIGIN, runId: "r" });

    expect(facts.some((f) => f.id === "technical-status-problems")).toBe(false);
    expect(report).toContain("2 URL(s) were not checked (NOT_REQUESTED 1, RATE_LIMITED 1)");
    expect(report).toContain("1 + 0 + 0 + 2 = 3 URLs in the run: matches");
    expect(basis).toMatchObject({ errored: 2, urls: 3 });
  });

  it("are not judged as bad sitemap entries or failing hreflang targets", () => {
    ingestSitemapJsonl(store, "s", JSON.stringify({ run_id: "sm", collected_at: "2026-11-05T09:00:00.000Z", url: `${ORIGIN}/a`, lastmod: null, sitemap_url: `${ORIGIN}/sitemap.xml` }));
    const alternates = [{ lang: "en", href: `${ORIGIN}/` }, { lang: "de", href: `${ORIGIN}/a` }];
    ingestCrawlJsonl(store, "s", [line("r", "/", { hreflang: alternates }), limited("r", "/a", 429, "RATE_LIMITED")].join("\n"), null);

    const { facts } = buildTechnicalAudit(store, { siteId: "s", origin: ORIGIN, runId: "r" });

    expect(facts.map((f) => f.id)).not.toContain("technical-sitemap-not-indexable");
    expect(facts.map((f) => f.id)).not.toContain("technical-hreflang-target");
  });

  it("are not reported as status changes between runs", () => {
    ingestCrawlJsonl(store, "s", line("old", "/a"), null);
    ingestCrawlJsonl(store, "s", limited("new", "/a", 429, "RATE_LIMITED"), null);

    const report = buildCrawlDiff(store, { siteId: "s", origin: ORIGIN, fromRunId: "old", toRunId: "new" });

    expect(report).toContain("Status changed: 0.");
  });
});
