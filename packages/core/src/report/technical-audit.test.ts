import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openStore, upsertSite, type Store } from "../db/store.js";
import { ingestCrawlJsonl } from "../ingest/crawl.js";
import { ingestSitemapJsonl } from "../ingest/sitemap.js";
import { buildTechnicalAudit, buildTechnicalReport } from "./technical-audit.js";

const SITE_ID = "site-1";
const ORIGIN = "https://example.com";
const RUN = "tech-run";

// One crawl record. Defaults describe a clean 200 page with an h1 and a canonical equal to the final URL.
function record(url: string, over: Record<string, unknown> = {}): string {
  return JSON.stringify({
    run_id: RUN, fetched_at: "2026-11-05T10:00:00.000Z", url, status: 200, final_url: url, redirect_chain: [],
    content_type: "text/html", title: `Title ${url}`, meta_description: null, canonical: url, lang: "tr", hreflang: [],
    headings: [{ level: 1, text: "H" }], word_count: 400, content_hash: "sha256:x", structured_data: [],
    jsonld_syntax_errors: 0, robots_allowed: true, raw_html_path: null, errors: [], ...over,
  });
}

// Six URLs with known answers:
//  /clean        200, clean (also carries one hreflang alternate)
//  /moved        200 after 1 redirect hop, no canonical, title shared with /shared-b, no h1
//  /shared-b     200, title shared with /moved
//  /private/x    robots-blocked, not fetched
//  /broken       HTTP 500, not fetched
//  /doc.pdf      not HTML, not fetched
const LINES = [
  record(`${ORIGIN}/clean`, { hreflang: [{ lang: "en", href: `${ORIGIN}/en/clean` }] }),
  record(`${ORIGIN}/moved`, {
    final_url: `${ORIGIN}/moved-final`, canonical: null, title: "Shared", headings: [{ level: 2, text: "Only h2" }],
    redirect_chain: [{ from: `${ORIGIN}/moved`, status: 301, to: `${ORIGIN}/moved-final` }],
  }),
  record(`${ORIGIN}/shared-b`, { title: "Shared", canonical: `${ORIGIN}/shared-canon` }),
  record(`${ORIGIN}/private/x`, { status: null, final_url: `${ORIGIN}/private/x`, robots_allowed: false, errors: [{ code: "ROBOTS_DISALLOWED", message: "blocked", retryable: false }] }),
  record(`${ORIGIN}/broken`, { status: 500, final_url: `${ORIGIN}/broken`, errors: [{ code: "HTTP_ERROR", message: "HTTP 500", retryable: true }] }),
  record(`${ORIGIN}/doc.pdf`, { content_type: "application/pdf", errors: [{ code: "NOT_HTML", message: "not HTML", retryable: false }] }),
].join("\n");

let dir: string;
let store: Store;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "core-tech-"));
  store = openStore(join(dir, "tech.sqlite"));
  upsertSite(store, { id: SITE_ID, name: "Example", canonicalOrigin: ORIGIN, sitemapUrl: null, urlCap: 500, createdAt: "2026-11-05T09:00:00.000Z" });
  ingestCrawlJsonl(store, SITE_ID, LINES, null);
});

afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const report = () => buildTechnicalReport(store, { siteId: SITE_ID, origin: ORIGIN, runId: RUN });
const section = (text: string, heading: string) => {
  const start = text.indexOf(`## ${heading}`);
  const next = text.indexOf("\n## ", start + 1);
  return text.slice(start, next === -1 ? undefined : next);
};

describe("buildTechnicalReport", () => {
  it("counts fetched, robots-blocked and errored URLs so they add up to the run", () => {
    const out = report();

    expect(section(out, "Counts")).toContain("- Fetched (no failures): 4, of which HTML pages with status 200: 3, of which not HTML: 1.");
    expect(section(out, "Counts")).toContain("- Robots-blocked (not fetched): 1.");
    expect(section(out, "Counts")).toContain("- Errors (not fetched): 1. By code: HTTP_ERROR 1.");
    expect(section(out, "Counts")).toContain("matches");
    expect(section(out, "Counts")).not.toContain("NOT_HTML 1");
  });

  it("lists the redirected URL with its hop count and final status, citing its row", () => {
    const sec = section(report(), "Redirects");

    expect(sec).toContain("- URLs with one or more redirect hops: 1.");
    expect(sec).toMatch(/- https:\/\/example\.com\/moved — 1 hop\(s\), final status 200 at https:\/\/example\.com\/moved-final \[row [0-9a-f-]{36}\]/);
  });

  it("reports missing canonical and a canonical that differs from the final URL", () => {
    const sec = section(report(), "Canonical");

    expect(sec).toContain("- Missing canonical (200 pages): 1.");
    expect(sec).toContain("https://example.com/moved — no canonical link");
    expect(sec).toContain("- Canonical differs from the final URL (200 pages): 1.");
    expect(sec).toContain(`https://example.com/shared-b — canonical ${ORIGIN}/shared-canon, final ${ORIGIN}/shared-b`);
  });

  it("reports titles shared by pages that are each their own canonical", () => {
    ingestCrawlJsonl(store, SITE_ID, ["/dup-a", "/dup-b"].map((p) => record(`${ORIGIN}${p}`, { run_id: "dups", title: "Twice" })).join("\n"), null);

    const sec = section(buildTechnicalReport(store, { siteId: SITE_ID, origin: ORIGIN, runId: RUN, extraRunIds: ["dups"] }), "Titles");

    expect(sec).toContain("- Missing title (200 pages): 0.");
    expect(sec).toContain("- Titles shared by more than one URL: 1 title(s) on 2 URL(s).");
    expect(sec).toContain('shared title "Twice"');
    // /moved redirects and /shared-b points its canonical elsewhere, so their common title is not a duplicate
    expect(sec).not.toContain('shared title "Shared"');
  });

  it("lists pages with hreflang alternates and says what is judged", () => {
    const sec = section(report(), "Hreflang");

    expect(sec).toContain("- Pages listing alternates: 1 (1 alternate link(s)). Return links and targets are judged only for crawled pages.");
    expect(sec).toContain("https://example.com/clean — alternates: en");
  });

  it("lists 200 pages with no h1", () => {
    const sec = section(report(), "Headings");

    expect(sec).toContain("- 200 pages with no h1: 1.");
    expect(sec).toContain("https://example.com/moved — no h1");
  });

  it("states robots-blocked URLs are not fetched and not missing, and that non-HTML has no on-page fields", () => {
    const sec = section(report(), "Missing data");

    expect(sec).toContain("- 1 URL(s) are not HTML (NOT_HTML): no on-page fields for them.");
    expect(sec).toContain("- 1 URL(s) were robots-blocked and not fetched. They are not counted as missing.");
  });

  it("lists Search Console pages that the crawl run did not check", () => {
    const out = buildTechnicalReport(store, {
      siteId: SITE_ID, origin: ORIGIN, runId: RUN,
      searchPages: [`${ORIGIN}/clean`, `${ORIGIN}/category/old`, `${ORIGIN}/category/old`, `${ORIGIN}/product/gone`],
    });
    const sec = section(out, "Coverage");

    expect(sec).toContain("- Search Console pages not in this crawl run: 2. Their status, redirects and canonical were not checked.");
    expect(sec).toContain(`- ${ORIGIN}/category/old — not crawled`);
    expect(sec).toContain(`- ${ORIGIN}/product/gone — not crawled`);
    expect(sec).not.toContain(`${ORIGIN}/clean — not crawled`);
  });

  it("says Search Console coverage was not checked when no Search Console file is given", () => {
    expect(section(report(), "Coverage")).toContain("- Search Console pages not in this crawl run: not checked (no Search Console file given).");
  });

  it("does not report a page with no static text as missing an h1, and lists it under Missing data", () => {
    const shell = record(`${ORIGIN}/app`, { run_id: "shell-run", word_count: 0, headings: [] });
    ingestCrawlJsonl(store, SITE_ID, shell, null);

    const out = buildTechnicalReport(store, { siteId: SITE_ID, origin: ORIGIN, runId: "shell-run" });

    expect(section(out, "Headings")).toContain("- 200 pages with no h1: 0.");
    expect(section(out, "Missing data")).toContain("- 1 page(s) returned no text in the static HTML (likely rendered by JavaScript)");
  });

  it("does not call a rendered page without text a static shell, and states how many pages were rendered", () => {
    const rendered = record(`${ORIGIN}/app`, { run_id: "render-run", word_count: 0, headings: [], rendered: true });
    ingestCrawlJsonl(store, SITE_ID, rendered, null);

    const out = buildTechnicalReport(store, { siteId: SITE_ID, origin: ORIGIN, runId: "render-run" });

    expect(section(out, "Missing data")).not.toContain("returned no text in the static HTML");
    expect(section(out, "Scope")).toContain("- Pages rendered in a browser: 1 of 1.");
  });

  it("lists the number of Search Console pages that were not crawled under Missing data", () => {
    const out = buildTechnicalReport(store, { siteId: SITE_ID, origin: ORIGIN, runId: RUN, searchPages: [`${ORIGIN}/gone-1`, `${ORIGIN}/gone-2`] });

    expect(section(out, "Missing data")).toContain("- 2 Search Console page(s) were not crawled, so their status, redirects and canonical are unknown.");
  });

  it("does not mention robots-blocked URLs under Missing data when there are none", () => {
    const clean = record(`${ORIGIN}/fine`, { run_id: "clean-run" });
    ingestCrawlJsonl(store, SITE_ID, clean, null);

    const out = buildTechnicalReport(store, { siteId: SITE_ID, origin: ORIGIN, runId: "clean-run" });

    expect(section(out, "Missing data")).not.toContain("robots-blocked");
  });

  it("keeps a run completed when its only non-HTML URL was fetched", () => {
    const textOnly = record(`${ORIGIN}/readme.txt`, { run_id: "text-run", content_type: "text/plain", errors: [{ code: "NOT_HTML", message: "not HTML", retryable: false }] });
    ingestCrawlJsonl(store, SITE_ID, textOnly, null);

    const status = (store.sqlite.prepare("SELECT status FROM crawl_runs WHERE id = ?").get("text-run") as { status: string }).status;

    expect(status).toBe("completed");
  });

  it("lists the URLs that returned an error with status, code and row id", () => {
    const sec = section(report(), "Status problems");

    expect(sec).toContain("- URLs with an error status: 1.");
    expect(sec).toMatch(/- https:\/\/example\.com\/broken — 500 HTTP_ERROR \[row [0-9a-f-]{36}\]/);
  });

  it("combines crawl runs: a Search Console page crawled in another run is checked, and its 404 after a redirect is listed", () => {
    // Given: a second run that crawled a Search Console URL which redirects and ends in 404
    const second = record(`${ORIGIN}/category/old`, {
      run_id: "gsc-run", status: 404, final_url: `${ORIGIN}/category/old-final`, title: null, canonical: null, headings: [], word_count: null,
      redirect_chain: [{ from: `${ORIGIN}/category/old`, status: 301, to: `${ORIGIN}/category/old-final` }],
      errors: [{ code: "NOT_FOUND", message: "HTTP 404", retryable: false }],
    });
    ingestCrawlJsonl(store, SITE_ID, second, null);

    // When: both runs are reported, with two Search Console pages
    const out = buildTechnicalReport(store, {
      siteId: SITE_ID, origin: ORIGIN, runId: RUN, extraRunIds: ["gsc-run"],
      searchPages: [`${ORIGIN}/category/old`, `${ORIGIN}/product/gone`],
    });

    // Then
    expect(section(out, "Coverage")).toContain("- Search Console pages not in this crawl run: 1.");
    expect(section(out, "Status problems")).toMatch(/category\/old — 404 NOT_FOUND, after 1 redirect hop\(s\) to https:\/\/example\.com\/category\/old-final/);
    expect(section(out, "Scope")).toContain("gsc-run");
  });

  it("treats a Search Console URL with a fragment as the same page", () => {
    const out = buildTechnicalReport(store, { siteId: SITE_ID, origin: ORIGIN, runId: RUN, searchPages: [`${ORIGIN}/clean#reviews`] });

    expect(section(out, "Coverage")).toContain("- Search Console pages not in this crawl run: 0.");
  });

  it("marks the run partial when any URL failed", () => {
    expect(report()).toContain("- URLs in the run: 6. Run status: partial (some URLs failed).");
  });
});


describe("buildTechnicalAudit", () => {
  it("returns the report and the counted facts with a severity, for summaries", () => {
    const audit = buildTechnicalAudit(store, { siteId: SITE_ID, origin: ORIGIN, runId: RUN, searchPages: [`${ORIGIN}/gone-1`] });

    expect(audit.report).toBe(buildTechnicalReport(store, { siteId: SITE_ID, origin: ORIGIN, runId: RUN, searchPages: [`${ORIGIN}/gone-1`] }));
    const byId = Object.fromEntries(audit.facts.map((f) => [f.id, f]));
    expect(byId["technical-status-problems"]).toMatchObject({ count: 1, severity: "medium" });
    expect(byId["technical-canonical-missing"]).toMatchObject({ count: 1, severity: "low" });
    expect(byId["technical-titles-shared"]).toBeUndefined();
    expect(byId["technical-search-pages-not-crawled"]).toMatchObject({ count: 1, severity: "medium" });
    expect(audit.facts.every((f) => f.count > 0)).toBe(true);
  });
});

describe("page signals", () => {
  const signals = (over: Record<string, unknown> = {}) => ({
    meta_robots: null, x_robots_tag: null, viewport: true, og: { title: true, description: true, image: true }, twitter_card: true,
    images: { total: 0, missing_alt: 0, missing_dimensions: 0, lazy: 0 }, html_bytes: 100, ...over,
  });
  const audit = (lines: string[]) => {
    ingestCrawlJsonl(store, SITE_ID, lines.join("\n"), null);
    return buildTechnicalAudit(store, { siteId: SITE_ID, origin: ORIGIN, runId: "sig-run" });
  };
  const page = (path: string, over: Record<string, unknown>) => record(`${ORIGIN}${path}`, { run_id: "sig-run", ...over });

  it("reports noindex from the meta tag or the header, and none for a plain page", () => {
    ingestSitemapJsonl(store, SITE_ID, [`${ORIGIN}/meta`, `${ORIGIN}/header`].map((url) => JSON.stringify({ url, lastmod: null, run_id: "sm", sitemap_url: `${ORIGIN}/sitemap.xml`, collected_at: "2026-11-05T10:00:00.000Z" })).join("\n"));
    const { report, facts } = audit([
      page("/meta", { signals: signals({ meta_robots: "NOINDEX, follow" }) }),
      page("/header", { signals: signals({ x_robots_tag: "googlebot: none" }) }),
      page("/plain", { signals: signals({ meta_robots: "index, max-image-preview:none" }) }),
    ]);

    expect(facts.find((f) => f.id === "technical-noindex")).toMatchObject({ count: 2, severity: "high" });
    const indexability = section(report, "Indexability");
    expect(indexability).toContain(`${ORIGIN}/meta`);
    expect(indexability).toContain(`${ORIGIN}/header`);
    expect(indexability).not.toContain(`${ORIGIN}/plain`);
    expect(indexability).toMatch(/\[row [^\]]+\]/);
  });

  it("says how many of the sitemap URLs the run checked", () => {
    ingestSitemapJsonl(store, SITE_ID, ["/a", "/b", "/c"].map((p) => JSON.stringify({ url: `${ORIGIN}${p}`, lastmod: null, run_id: "sm", sitemap_url: `${ORIGIN}/sitemap.xml`, collected_at: "2026-11-05T10:00:00.000Z" })).join("\n"));
    const { report } = audit([page("/a", { signals: signals() })]);

    expect(section(report, "Sitemap")).toContain("Sitemap URLs checked in this run: 1 of 3.");
    expect(section(report, "Missing data")).toContain("Only 1 of 3 sitemap URL(s) were checked in this run");
  });

  it("treats a noindex page that the sitemap does not list as information, not a high finding", () => {
    ingestSitemapJsonl(store, SITE_ID, JSON.stringify({ url: `${ORIGIN}/listed`, lastmod: null, run_id: "sm", sitemap_url: `${ORIGIN}/sitemap.xml`, collected_at: "2026-11-05T10:00:00.000Z" }));
    const { facts, report } = audit([
      page("/listed", { signals: signals({ meta_robots: "noindex" }) }),
      page("/login", { signals: signals({ meta_robots: "noindex,follow" }) }),
    ]);

    expect(facts.find((f) => f.id === "technical-noindex")).toMatchObject({ count: 1, severity: "high" });
    expect(facts.find((f) => f.id === "technical-noindex-other")).toMatchObject({ count: 1, severity: "info" });
    expect(section(report, "Indexability")).toContain(`${ORIGIN}/login`);
  });

  it("counts viewport, social tag, image, length and URL problems", () => {
    const { facts } = audit([
      page("/Bad_Path", {
        title: "x".repeat(61), meta_description: "d".repeat(161),
        signals: signals({ viewport: false, og: { title: false, description: false, image: false }, images: { total: 3, missing_alt: 2, missing_dimensions: 1, lazy: 0 } }),
      }),
      page("/good", { meta_description: "fine", signals: signals() }),
    ]);

    const counts = Object.fromEntries(facts.map((f) => [f.id, f.count]));
    expect(counts).toMatchObject({
      "technical-viewport-missing": 1, "technical-og-missing": 1, "technical-img-alt-missing": 1, "technical-img-dimensions-missing": 1,
      "technical-title-long": 1, "technical-description-long": 1, "technical-url-hygiene": 1,
    });
  });

  it("says page signals are unknown for a run recorded without them", () => {
    const { report, facts } = audit([page("/old", {})]);

    expect(section(report, "Missing data")).toContain("1 page(s) were crawled without page signals");
    expect(facts.some((f) => f.id === "technical-noindex" || f.id === "technical-viewport-missing")).toBe(false);
  });
});

describe("template groups", () => {
  const signals = (over: Record<string, unknown> = {}) => ({
    meta_robots: null, x_robots_tag: null, viewport: true, og: { title: true, description: true, image: true }, twitter_card: true,
    images: { total: 0, missing_alt: 0, missing_dimensions: 0, lazy: 0 }, html_bytes: 100, ...over,
  });
  const page = (path: string, over: Record<string, unknown>) => record(`${ORIGIN}${path}`, { run_id: "tpl-run", ...over });
  // n pages under /prefix/, built by `make(i)`
  const many = (prefix: string, n: number, make: (i: number) => Record<string, unknown>) =>
    Array.from({ length: n }, (_, i) => page(`/${prefix}/p${i}`, make(i)));
  const audit = (lines: string[]) => {
    ingestCrawlJsonl(store, SITE_ID, lines.join("\n"), null);
    return buildTechnicalAudit(store, { siteId: SITE_ID, origin: ORIGIN, runId: "tpl-run" });
  };
  const good = (i: number) => ({ title: `Good ${i}`, meta_description: `d${i}`, word_count: 500, content_hash: `sha256:g${i}`, signals: signals({ main_word_count: 400 }) });
  const thin = (i: number) => ({ title: `Thin ${i}`, meta_description: `d${i}`, word_count: 300, content_hash: `sha256:t${i}`, signals: signals({ main_word_count: 40 }) });

  it("uses the project's thin-content word setting instead of the default", () => {
    // 60 main words: fine at the default of 100 words? No, thin. With the setting at 50 it is not.
    const sixty = (i: number) => ({ title: `Mid ${i}`, meta_description: `d${i}`, word_count: 300, content_hash: `sha256:m${i}`, signals: signals({ main_word_count: 60 }) });
    ingestCrawlJsonl(store, SITE_ID, many("notes", 10, sixty).join("\n"), null);

    const byDefault = buildTechnicalAudit(store, { siteId: SITE_ID, origin: ORIGIN, runId: "tpl-run" });
    const relaxed = buildTechnicalAudit(store, { siteId: SITE_ID, origin: ORIGIN, runId: "tpl-run", thinWords: 50 });

    expect(byDefault.facts.some((f) => f.id === "technical-template-thin")).toBe(true);
    expect(relaxed.facts.some((f) => f.id === "technical-template-thin")).toBe(false);
    expect(section(relaxed.report, "Template groups")).toContain("under 50 main-content words");
  });

  it("judges two groups separately and flags only the thin one, citing rows", () => {
    const { report, facts } = audit([...many("guides", 10, good), ...many("words", 10, thin)]);
    const sec = section(report, "Template groups");

    expect(sec).toContain("/guides/*: 10 pages");
    expect(sec).toContain("/words/*: 10 pages");
    expect(sec).toMatch(/\/words\/\*[^\n]*flagged: thin/);
    expect(sec).not.toMatch(/\/guides\/\*[^\n]*flagged/);
    expect(sec).toMatch(/\/words\/p0 — 40 main-content words \[row [0-9a-f-]{36}\]/);
    expect(facts.find((f) => f.id === "technical-template-thin")).toMatchObject({ count: 10, severity: "low" });
  });

  it("uses main-content words, not the whole-page count, when the signal exists", () => {
    const { report } = audit(many("words", 10, thin));

    expect(section(report, "Template groups")).toContain("median 40 main-content words, minimum 40");
  });

  it("words a group's share of the sitemap so it is not read as crawl coverage, and never rounds it to 0%", () => {
    const urls = [...Array.from({ length: 10 }, (_, i) => `/words/p${i}`), ...Array.from({ length: 2500 }, (_, i) => `/big/p${i}`)];
    ingestSitemapJsonl(store, SITE_ID, urls.map((p) => JSON.stringify({ url: `${ORIGIN}${p}`, lastmod: null, run_id: "sm", sitemap_url: `${ORIGIN}/sitemap.xml`, collected_at: "2026-11-05T10:00:00.000Z" })).join("\n"));
    const { report } = audit(many("words", 10, good));

    expect(section(report, "Template groups")).toContain("10 of 10 sitemap URLs crawled; the group holds under 1% of all sitemap URLs");
  });

  it("does not judge a group below the minimum size", () => {
    const { report, facts } = audit(many("tiny", 9, thin));

    expect(section(report, "Template groups")).toContain("below the minimum of 10 pages");
    expect(facts.some((f) => f.id.startsWith("technical-template"))).toBe(false);
  });

  it("flags a group whose pages share one content hash and reports the share", () => {
    const { report, facts } = audit(many("tags", 10, (i) => ({ ...good(i), content_hash: "sha256:same" })));

    expect(section(report, "Template groups")).toMatch(/\/tags\/\*[^\n]*flagged: identical content/);
    expect(section(report, "Template groups")).toContain("identical content hash: 100%");
    expect(facts.find((f) => f.id === "technical-template-duplicate")).toMatchObject({ count: 10, severity: "medium" });
  });

  it("reports word counts as unknown, not thin, for pages with no static text and no rendering", () => {
    const { report, facts } = audit(many("app", 10, (i) => ({ title: `App ${i}`, word_count: 0, content_hash: "sha256:empty", signals: signals() })));
    const sec = section(report, "Template groups");

    expect(facts.some((f) => f.id.startsWith("technical-template"))).toBe(false);
    expect(sec).toContain("word count unknown for 10 of 10");
    expect(section(report, "Missing data")).toContain("Template groups: word count and content hash are unknown");
  });

  it("falls back to the page word count when a page has no main-content signal", () => {
    const { report } = audit(many("old", 10, (i) => ({ title: `Old ${i}`, content_hash: `sha256:o${i}`, word_count: 60, signals: signals() })));

    expect(section(report, "Template groups")).toContain("median 60 words on the whole page, minimum 60");
    expect(section(report, "Template groups")).toMatch(/\/old\/p0 — 60 words on the whole page \[row /);
  });

  it("says how many of a group's word counts are whole-page counts when only some have the signal", () => {
    const bare = (i: number) => ({ title: `Bare ${i}`, content_hash: `sha256:b${i}`, word_count: 60, signals: signals() });
    const { report } = audit([...many("words", 10, thin), ...Array.from({ length: 2 }, (_, i) => page(`/words/bare${i}`, bare(i)))]);

    expect(section(report, "Template groups")).toContain("median 40 main-content words (2 of 12 counted on the whole page)");
  });

  it("accounts for every crawled page in the grouped line", () => {
    const { report } = audit([
      ...many("words", 10, good),
      page("/about", good(20)),
      page("/words/hidden", { ...good(21), signals: signals({ main_word_count: 400, meta_robots: "noindex" }) }),
      page("/words/copy", { ...good(22), canonical: `${ORIGIN}/words/p0` }),
    ]);

    expect(section(report, "Template groups")).toContain("- Grouped: 10 of 13 crawled HTML page(s). Not grouped: 1 with no or one path segment, 1 noindex, 1 redirected or canonical elsewhere.");
    expect(section(report, "Missing data")).toContain("- Titles and descriptions were not judged on 2 of 13 page(s): 1 noindex, 1 redirected or canonical elsewhere.");
  });

  it("counts a crawled noindex page as crawled in a group's sitemap coverage", () => {
    const urls = [...Array.from({ length: 10 }, (_, i) => `/words/p${i}`), "/words/hidden"];
    ingestSitemapJsonl(store, SITE_ID, urls.map((p) => JSON.stringify({ url: `${ORIGIN}${p}`, lastmod: null, run_id: "sm", sitemap_url: `${ORIGIN}/sitemap.xml`, collected_at: "2026-11-05T10:00:00.000Z" })).join("\n"));
    const { report } = audit([...many("words", 10, good), page("/words/hidden", { ...good(21), signals: signals({ main_word_count: 400, meta_robots: "noindex" }) })]);

    expect(section(report, "Template groups")).toContain("11 of 11 sitemap URLs crawled");
  });

  it("says when the crawl covers only part of a group's sitemap URLs", () => {
    ingestSitemapJsonl(store, SITE_ID, Array.from({ length: 40 }, (_, i) => JSON.stringify({ url: `${ORIGIN}/guides/p${i}`, lastmod: null, run_id: "sm", sitemap_url: `${ORIGIN}/sitemap.xml`, collected_at: "2026-11-05T10:00:00.000Z" })).join("\n"));
    const { report } = audit(many("guides", 10, good));

    expect(section(report, "Template groups")).toContain("10 of 40 sitemap URLs crawled");
    expect(section(report, "Missing data")).toContain("Template groups: the crawl covers only part");
  });
});

describe("anchor texts", () => {
  const linking = (path: string, anchors: [string, string][]) => record(`${ORIGIN}${path}`, { run_id: "anchor-run", signals: { anchors } });

  it("lists how many texts the content links of a much linked page use, without a finding", () => {
    ingestCrawlJsonl(store, SITE_ID, [
      linking("/1", [[`${ORIGIN}/x`, "Widgets"], [`${ORIGIN}/y`, "Prices"]]),
      linking("/2", [[`${ORIGIN}/x`, "widgets"], [`${ORIGIN}/y`, "Price list"]]),
      linking("/3", [[`${ORIGIN}/x`, "Widgets"], [`${ORIGIN}/y`, "Prices"], [`${ORIGIN}/z`, "Once"]]),
    ].join("\n"), null);

    const { report, facts } = buildTechnicalAudit(store, { siteId: SITE_ID, origin: ORIGIN, runId: "anchor-run" });

    expect(report).toContain("- Pages linked from content on 3 or more pages: 2, of which with a single anchor text: 1.");
    expect(report).toContain(`- ${ORIGIN}/x — linked from 3 page(s) with 1 text(s): "Widgets"`);
    expect(report).toContain(`- ${ORIGIN}/y — linked from 3 page(s) with 2 text(s): "Prices", "Price list"`);
    expect(report).not.toContain(`${ORIGIN}/z —`);
    expect(facts.some((f) => f.id.includes("anchor-text"))).toBe(false);
  });
});

describe("noindex pages", () => {
  it("are not judged for title, description or canonical presence", () => {
    const signals = (meta_robots: string | null) => ({ meta_robots, x_robots_tag: null, viewport: true, og: { title: true, description: true, image: true }, images: { total: 0, missing_alt: 0, missing_dimensions: 0 }, links: [] });
    const hidden = (path: string, over: Record<string, unknown>) => record(`${ORIGIN}/${path}`, { run_id: "noindex-run", canonical: null, signals: signals("noindex, follow"), ...over });
    ingestCrawlJsonl(store, SITE_ID, [
      record(`${ORIGIN}/indexed`, { run_id: "noindex-run", canonical: null, title: "Short", signals: signals(null) }),
      hidden("login", { title: "Short" }),
      hidden("account", { title: "Short" }),
      hidden("cart", { title: null }),
    ].join("\n"), null);

    const { facts, report: out } = buildTechnicalAudit(store, { siteId: SITE_ID, origin: ORIGIN, runId: "noindex-run" });
    const count = (id: string) => facts.find((f) => f.id === id)?.count ?? 0;

    expect(["technical-canonical-missing", "technical-title-short", "technical-title-missing", "technical-description-missing", "technical-titles-shared"].map(count)).toEqual([1, 1, 0, 1, 0]);
    expect(out).toContain("noindex");
    expect(section(out, "Titles")).toContain("judged on 1 of 4 page(s)");
  });
});
