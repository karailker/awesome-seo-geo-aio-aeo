// Cases found on a real Shopify store (2026-12-07): each of these was reported as a problem and was not one.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openStore, upsertSite, type Store } from "./db/store.js";
import { ingestCrawlJsonl } from "./ingest/crawl.js";
import { deriveCrawlObservations } from "./ingest/geo.js";
import { ingestSitemapJsonl } from "./ingest/sitemap.js";
import { buildTechnicalAudit } from "./report/technical-audit.js";
import { generateSitemap } from "./sitemap-generate.js";

const ORIGIN = "https://example.com";
const u = (path: string) => `${ORIGIN}${path}`;
let dir: string;
let store: Store;

const signals = (over: Record<string, unknown> = {}) => ({
  meta_robots: null, x_robots_tag: null, viewport: true, og: { title: true, description: true, image: true }, twitter_card: true,
  images: { total: 0, missing_alt: 0, missing_dimensions: 0, lazy: 0 }, html_bytes: 100, ...over,
});
const page = (path: string, over: Record<string, unknown> = {}) =>
  JSON.stringify({
    run_id: "r", fetched_at: "2026-11-05T10:00:00.000Z", url: u(path), status: 200, final_url: u(path), redirect_chain: [],
    content_type: "text/html", title: path, meta_description: "d", canonical: u(path), lang: "en", hreflang: [],
    headings: [{ level: 1, text: "H" }], word_count: 400, content_hash: "sha256:x", structured_data: [], robots_allowed: true,
    raw_html_path: null, errors: [], signals: signals(), ...over,
  });
const ingest = (lines: string[]) => ingestCrawlJsonl(store, "s", lines.join("\n"), null);
const sitemap = (paths: string[]) =>
  ingestSitemapJsonl(store, "s", paths.map((p) => JSON.stringify({ url: u(p), lastmod: null, run_id: "sm", sitemap_url: u("/sitemap.xml"), collected_at: "2026-11-05T10:00:00.000Z" })).join("\n"));
const audit = () => buildTechnicalAudit(store, { siteId: "s", origin: ORIGIN, runId: "r" });
const counts = () => Object.fromEntries(audit().facts.map((f) => [f.id, f.count]));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "core-fp-"));
  store = openStore(join(dir, "s.sqlite"));
  upsertSite(store, { id: "s", name: "Example", canonicalOrigin: ORIGIN, sitemapUrl: null, urlCap: 500, createdAt: "2026-11-05T09:00:00.000Z" });
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("canonical comparison", () => {
  it("treats percent-encoding case as the same URL", () => {
    sitemap(["/i%CC%87m"]);
    ingest([page("/i%CC%87m", { canonical: u("/i%cc%87m") })]);

    expect(counts()["technical-canonical-differs"]).toBeUndefined();
    expect(counts()["technical-sitemap-not-indexable"]).toBeUndefined();
    expect(generateSitemap(store, "s", "r").urls).toBe(1);
  });

  it("does not report a variant URL that points to the same page without its query", () => {
    ingest([page("/p"), page("/p?variant=1", { canonical: u("/p"), title: "/p" }), page("/q?variant=2", { canonical: u("/other") })]);

    expect(counts()["technical-canonical-differs"]).toBe(1);
  });
});

describe("duplicate pages are not counted twice", () => {
  it("judges titles and lengths only on pages that neither redirect nor point elsewhere", () => {
    const long = "t".repeat(80);
    ingest([
      page("/p", { title: long }),
      page("/p?variant=1", { title: long, canonical: u("/p") }),
      page("/old", { title: long, final_url: u("/p"), canonical: u("/p"), redirect_chain: [{ from: u("/old"), status: 301, to: u("/p") }] }),
    ]);

    expect(counts()["technical-titles-shared"]).toBeUndefined();
    expect(counts()["technical-title-long"]).toBe(1);
  });

  it("still reports two real pages that share a title", () => {
    ingest([page("/a", { title: "Same" }), page("/b", { title: "Same" })]);

    expect(counts()["technical-titles-shared"]).toBe(1);
  });
});

describe("sitemap membership follows the latest discovery", () => {
  it("drops URLs that left the sitemap and adds URLs first seen by a crawl", () => {
    sitemap(["/kept", "/removed"]);
    ingest([page("/later")]);
    sitemap(["/kept", "/later"]);

    const rows = store.sqlite.prepare("SELECT url, source FROM pages ORDER BY url").all();

    expect(rows).toEqual([{ url: u("/kept"), source: "sitemap" }, { url: u("/later"), source: "sitemap" }, { url: u("/removed"), source: "crawl" }]);
  });
});

describe("checks added after comparing with claude-seo", () => {
  it("reports a lazy first image and links without text", () => {
    ingest([page("/a", { signals: signals({ first_image_lazy: true, links_without_text: 2 }) }), page("/b", { signals: signals({ first_image_lazy: false, links_without_text: 0 }) })]);

    expect(counts()).toMatchObject({ "technical-first-image-lazy": 1, "technical-links-no-text": 1 });
  });

  it("judges thin content and heading order on the main content when the crawler measured it", () => {
    ingest([page("/a", { word_count: 900, headings: [{ level: 1, text: "H" }, { level: 4, text: "menu" }], signals: signals({ main_word_count: 120, main_heading_levels: [1, 2] }) })]);
    deriveCrawlObservations(store, "s", "r");

    const value = (metric: string) => (store.sqlite.prepare("SELECT value FROM observations WHERE metric = ?").get(metric) as { value: number }).value;

    expect(value("word_count")).toBe(120);
    expect(value("heading_skip")).toBe(0);
  });
});

describe("gaps stated in the report body are also missing data", () => {
  const missing = () => {
    const report = audit().report;
    return report.slice(report.indexOf("## Missing data"));
  };

  it("says how many pages titles were not judged on, and that nothing was rendered", () => {
    ingest([page("/p"), page("/p?variant=1", { canonical: u("/p") })]);

    expect(missing()).toContain("- Titles and descriptions were not judged on 1 of 2 page(s)");
    expect(missing()).toContain("- No page was rendered in a browser");
  });
});
