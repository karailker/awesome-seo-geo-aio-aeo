import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openStore, upsertSite, type Store } from "./db/store.js";
import { ingestCrawlJsonl } from "./ingest/crawl.js";
import { uncrawledLinks } from "./links.js";
import { buildTechnicalAudit } from "./report/technical-audit.js";

const ORIGIN = "https://example.com";
const u = (path: string) => `${ORIGIN}${path}`;
let dir: string;
let store: Store;

function page(path: string, links: string[] | null, over: Record<string, unknown> = {}) {
  return JSON.stringify({
    run_id: "r", fetched_at: "2026-11-05T10:00:00.000Z", url: u(path), status: 200, final_url: u(path), redirect_chain: [],
    content_type: "text/html", title: path, meta_description: "d", canonical: u(path), lang: "tr", hreflang: [],
    headings: [{ level: 1, text: "H" }], word_count: 400, content_hash: "sha256:x", structured_data: [], robots_allowed: true,
    raw_html_path: null, errors: [], signals: links === null ? null : { links: links.map(u) }, ...over,
  });
}

const audit = (lines: string[]) => {
  ingestCrawlJsonl(store, "s", lines.join("\n"), null);
  return buildTechnicalAudit(store, { siteId: "s", origin: ORIGIN, runId: "r" });
};
const section = (report: string, heading: string) => report.split(`## ${heading}`)[1]?.split("\n## ")[0] ?? "";
const counts = (facts: { id: string; count: number }[]) => Object.fromEntries(facts.map((f) => [f.id, f.count]));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "core-links-"));
  store = openStore(join(dir, "l.sqlite"));
  upsertSite(store, { id: "s", name: "Example", canonicalOrigin: ORIGIN, sitemapUrl: null, urlCap: 500, createdAt: "2026-11-05T09:00:00.000Z" });
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("internal link graph", () => {
  it("reports broken links, orphans and pages deeper than three clicks", () => {
    const { report, facts } = audit([
      page("/", ["/a", "/gone", "/moved"]),
      page("/a", ["/b"]),
      page("/b", ["/c"]),
      page("/c", ["/d"]),
      page("/d", []),
      page("/orphan", ["/orphan"]),
      page("/new", [], { url: u("/new") }),
      page("/moved", [], { final_url: u("/new"), redirect_chain: [{ from: u("/moved"), status: 301, to: u("/new") }] }),
      page("/gone", null, { status: 404, errors: [{ code: "NOT_FOUND", message: "HTTP 404", retryable: false }] }),
    ]);

    expect(counts(facts)).toMatchObject({ "technical-links-broken": 1, "technical-links-orphan": 1, "technical-links-deep": 1 });
    const links = section(report, "Internal links");
    expect(links).toContain(`${u("/gone")} — 404, linked from ${u("/")}`);
    expect(links).toContain(`${u("/orphan")} — no internal link`);
    expect(links).toContain(`${u("/d")} — 4 clicks`);
    expect(links).not.toContain(`${u("/new")} — no internal link`);
  });

  it("does not claim orphans or depth when linked pages were not crawled", () => {
    const { report, facts } = audit([page("/", ["/unseen"]), page("/maybe", [])]);

    expect(counts(facts)["technical-links-orphan"]).toBeUndefined();
    expect(section(report, "Missing data")).toContain("1 internal link target(s) were not crawled");
    expect(section(report, "Internal links")).toContain("not judged");
  });

  it("says links are unknown for a run without them", () => {
    const { report, facts } = audit([page("/", null), page("/x", null)]);

    expect(counts(facts)["technical-links-orphan"]).toBeUndefined();
    expect(section(report, "Internal links")).toContain("not judged");
  });

  it("lists link targets that no run fetched", () => {
    audit([page("/", ["/a", "/unseen"]), page("/a", ["/unseen", "/other"])]);

    expect(uncrawledLinks(store, "s", ["r"])).toEqual([u("/other"), u("/unseen")]);
  });
});
