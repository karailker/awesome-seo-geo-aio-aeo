import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openStore, upsertSite, type Store } from "./db/store.js";
import { ingestCrawlJsonl } from "./ingest/crawl.js";
import { ingestSitemapJsonl } from "./ingest/sitemap.js";
import { buildTechnicalAudit } from "./report/technical-audit.js";
import { generateSitemap } from "./sitemap-generate.js";

const ORIGIN = "https://example.com";
const u = (path: string) => `${ORIGIN}${path}`;
let dir: string;
let store: Store;

const page = (path: string, over: Record<string, unknown> = {}) =>
  JSON.stringify({
    run_id: "r", fetched_at: "2026-11-05T10:00:00.000Z", url: u(path), status: 200, final_url: u(path), redirect_chain: [],
    content_type: "text/html", title: path, meta_description: "d", canonical: u(path), lang: "en", hreflang: [],
    headings: [{ level: 1, text: "H" }], word_count: 400, content_hash: "sha256:x", structured_data: [], robots_allowed: true,
    raw_html_path: null, errors: [], ...over,
  });
const alt = (lang: string, path: string) => ({ lang, href: u(path) });
const ingest = (lines: string[]) => ingestCrawlJsonl(store, "s", lines.join("\n"), null);
const audit = () => buildTechnicalAudit(store, { siteId: "s", origin: ORIGIN, runId: "r" });
const section = (report: string, heading: string) => report.split(`## ${heading}`)[1]?.split("\n## ")[0] ?? "";
const counts = (facts: { id: string; count: number }[]) => Object.fromEntries(facts.map((f) => [f.id, f.count]));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "core-sm-"));
  store = openStore(join(dir, "s.sqlite"));
  upsertSite(store, { id: "s", name: "Example", canonicalOrigin: ORIGIN, sitemapUrl: null, urlCap: 500, createdAt: "2026-11-05T09:00:00.000Z" });
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("hreflang validation", () => {
  it("reports invalid codes, a missing self reference, a missing return link and a broken target", () => {
    ingest([
      page("/en", { hreflang: [alt("en", "/en"), alt("de-DE", "/de"), alt("en-UK", "/en"), alt("es-419", "/en"), alt("zh-Hant", "/gone"), alt("x-default", "/en")] }),
      page("/de", { hreflang: [alt("de", "/de")] }),
      page("/noself", { hreflang: [alt("fr", "/de")] }),
      page("/gone", { status: 404, errors: [{ code: "NOT_FOUND", message: "HTTP 404", retryable: false }] }),
    ]);

    const { report, facts } = audit();

    expect(counts(facts)).toMatchObject({
      "technical-hreflang-code": 1, "technical-hreflang-self": 1, "technical-hreflang-return": 2, "technical-hreflang-target": 1,
    });
    const text = section(report, "Hreflang");
    expect(text).toContain("invalid code(s): en-UK, es-419");
    expect(text).toContain(`${u("/en")} — no return link from ${u("/de")}`);
  });
});

describe("sitemap validation and generation", () => {
  const sitemap = (entries: [string, string | null][]) =>
    ingestSitemapJsonl(store, "s", entries.map(([path, lastmod]) => JSON.stringify({ url: u(path), lastmod, run_id: "sm", sitemap_url: u("/sitemap.xml"), collected_at: "2026-11-05T10:00:00.000Z" })).join("\n"));

  const lines = [
    page("/good", { hreflang: [alt("en", "/good")] }),
    page("/hidden", { signals: { meta_robots: "noindex" } }),
    page("/moved", { final_url: u("/good"), redirect_chain: [{ from: u("/moved"), status: 301, to: u("/good") }] }),
    page("/copy", { canonical: u("/good") }),
    page("/a&b"),
  ];

  it("lists sitemap URLs that should not be in a sitemap, and future lastmod dates", () => {
    sitemap([["/good", "2030-01-01"], ["/hidden", null], ["/moved", null], ["/copy", null]]);
    ingest(lines);

    const { report, facts } = audit();

    expect(counts(facts)).toMatchObject({ "technical-sitemap-not-indexable": 3, "technical-sitemap-lastmod-future": 1 });
    expect(section(report, "Sitemap")).toContain(`${u("/hidden")} — noindex`);
  });

  it("writes only indexable canonical pages, escaped, with their alternates", () => {
    ingest(lines);

    const { xml, urls } = generateSitemap(store, "s", "r");

    expect(urls).toBe(2);
    expect(xml).toContain(`<loc>${u("/a&amp;b")}</loc>`);
    expect(xml).toContain(`<xhtml:link rel="alternate" hreflang="en" href="${u("/good")}"/>`);
    expect(xml).not.toContain("/hidden");
    expect(xml).not.toContain("/moved");
    expect(xml).not.toContain("<priority>");
  });
});

describe("sitemap lastmod", () => {
  it("writes lastmod only for URLs whose own sitemap gave one", () => {
    ingestSitemapJsonl(store, "s", [["/a", "2026-10-01"], ["/b", null]].map(([path, lastmod]) => JSON.stringify({ url: u(path as string), lastmod, run_id: "sm", sitemap_url: u("/sitemap.xml"), collected_at: "2026-11-05T10:00:00.000Z" })).join("\n"));
    ingest([page("/a"), page("/b")]);

    const { xml, withLastmod } = generateSitemap(store, "s", "r");

    expect(withLastmod).toBe(1);
    expect(xml).toContain(`<loc>${u("/a")}</loc>\n    <lastmod>2026-10-01</lastmod>`);
    expect(xml.match(/<lastmod>/g)).toHaveLength(1);
  });
});

describe("retired structured data", () => {
  it("lists types Google no longer shows, as information only", () => {
    ingest([page("/faq", { structured_data: [{ syntax: "json-ld", type: "FAQPage", item: {} }, { syntax: "json-ld", type: "Article", item: {} }] })]);

    const { report, facts } = audit();

    expect(facts.find((f) => f.id === "technical-schema-retired")).toMatchObject({ count: 1, severity: "info" });
    expect(section(report, "Structured data types")).toContain("FAQPage");
    expect(section(report, "Structured data types")).not.toContain("Article");
  });
});
