import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { validateFindings, type Finding } from "../analysis/evidence.js";
import { reconcileSitemapWithGsc } from "../analysis/reconcile.js";
import { ingestGscJsonl } from "../ingest/gsc.js";
import { ingestBingJsonl } from "../ingest/bing.js";
import { ingestGa4Jsonl } from "../ingest/ga4.js";
import { ingestMetricaJsonl } from "../ingest/metrica.js";
import { openStore, upsertPage, upsertSite, type Store } from "../db/store.js";
import { buildSeoAudit, buildSeoAuditReport } from "./seo-audit.js";

const GSC = readFileSync(new URL("../../tests/fixtures/gsc/period-run.jsonl", import.meta.url), "utf8");
const METRICA = readFileSync(new URL("../../tests/fixtures/metrica/traffic-2026-10.jsonl", import.meta.url), "utf8");
const GA4_SOURCES = readFileSync(new URL("../../tests/fixtures/ga4/sources-2026-10.jsonl", import.meta.url), "utf8");
const BING_RANK = readFileSync(new URL("../../tests/fixtures/bing/rank-2026-10.jsonl", import.meta.url), "utf8");
const SITE_ID = "site-1";
const PERIOD = { periodStart: "2026-10-01", periodEnd: "2026-10-31" };
const INPUT = { siteId: SITE_ID, origin: "https://example.com", ...PERIOD };

let dir: string;
let store: Store;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "core-report-"));
  store = openStore(join(dir, "report.sqlite"));
  upsertSite(store, {
    id: SITE_ID,
    name: "Example",
    canonicalOrigin: "https://example.com",
    sitemapUrl: null,
    urlCap: 500,
    createdAt: "2026-11-05T09:00:00.000Z",
  });
  for (const path of ["a", "b", "d"]) {
    upsertPage(store, {
      id: `page-${path}`,
      siteId: SITE_ID,
      url: `https://example.com/${path}`,
      source: "sitemap",
      lastmod: null,
      firstSeenAt: "2026-11-05T10:00:00.000Z",
      lastSeenAt: "2026-11-05T10:00:00.000Z",
    });
  }
});

afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const countObservations = () =>
  (store.sqlite.prepare("SELECT COUNT(*) AS n FROM observations").get() as { n: number }).n;

describe("ingestGscJsonl", () => {
  it("writes four observations per row and keeps them when re-ingested", () => {
    const first = ingestGscJsonl(store, SITE_ID, GSC);
    expect(first).toMatchObject({ lines: 6, ingested: 6, skipped: 0 });
    expect(countObservations()).toBe(24);

    ingestGscJsonl(store, SITE_ID, GSC);
    expect(countObservations()).toBe(24);
  });

  it("updates a value when the same period is re-collected", () => {
    ingestGscJsonl(store, SITE_ID, GSC);
    const updated = GSC.replace('"clicks":15', '"clicks":21');

    ingestGscJsonl(store, SITE_ID, updated);

    const row = store.sqlite
      .prepare("SELECT value FROM observations WHERE source = 'gsc' AND entity_id = ? AND metric = 'clicks'")
      .get("https://example.com/b") as { value: number };
    expect(row.value).toBe(21);
  });
});

describe("reconcileSitemapWithGsc", () => {
  it("lists URLs present in only one of sitemap and Search Console", () => {
    ingestGscJsonl(store, SITE_ID, GSC);

    const recon = reconcileSitemapWithGsc(store, SITE_ID, PERIOD.periodStart, PERIOD.periodEnd);

    expect(recon.sitemapOnly).toEqual(["https://example.com/d"]);
    expect(recon.sourceOnly).toEqual(["https://example.com/c"]);
    expect(recon.both).toBe(2);
  });
});

describe("buildSeoAuditReport", () => {
  it("reports findings with evidence and drops none that cite valid observations", () => {
    ingestGscJsonl(store, SITE_ID, GSC);

    const report = buildSeoAuditReport(store, INPUT);

    expect(report).toContain("### 1 page(s) with at least 50 impressions and zero clicks");
    expect(report).toContain("### 1 query(ies) ranking at positions 8-20 with 100+ impressions");
    expect(report).toContain("Candidate findings: 2. Kept: 2. Dropped: 0.");
    expect(report).toContain("In sitemap, no Search Console page data for this period (1):");
    expect(report).toContain("https://example.com/d");
  });

  it("flags a sitemap that hit the URL cap as possibly truncated", () => {
    store.sqlite.prepare("UPDATE sites SET url_cap = 3").run(); // beforeEach ingests 3 sitemap pages

    const report = buildSeoAuditReport(store, INPUT);

    expect(report).toContain("3 URLs equals the URL cap (3). The sitemap may be truncated");
  });

  it("does not flag a sitemap that is larger than the URL cap as truncated", () => {
    store.sqlite.prepare("UPDATE sites SET url_cap = 2").run(); // beforeEach ingests 3 sitemap pages

    const report = buildSeoAuditReport(store, INPUT);

    expect(report).not.toContain("equals the URL cap");
  });

  it("reports GA4 AI referral sessions as a measured finding with evidence", () => {
    ingestGa4Jsonl(store, SITE_ID, "https://example.com", GA4_SOURCES);

    const report = buildSeoAuditReport(store, INPUT);

    expect(report).toContain("- GA4 AI referral sessions: 14 from 1 source(s): chatgpt.com (14).");
    expect(report).toContain("### 14 AI referral session(s) in the period");
    expect(report).toContain("Direct GA4 data for 2026-10-01 to 2026-10-31; the host list is project-defined.");
    expect(report).toContain("Candidate findings: 1. Kept: 1. Dropped: 0.");
  });

  it("names GA4 in the scope only after GA4 data is ingested", () => {
    const before = buildSeoAuditReport(store, INPUT);
    expect(before).toContain("- Sources in this report: sitemap. Not included: GA4, Bing, Yandex. Crawl and performance results are not part of the search checks.");

    ingestGa4Jsonl(store, SITE_ID, "https://example.com", GA4_SOURCES);
    const after = buildSeoAuditReport(store, INPUT);

    expect(after).toContain("- Sources in this report: sitemap, GA4. Not included: Bing, Yandex. Crawl and performance results are not part of the search checks.");
  });

  it("lists a page-level gap under Missing data when Bing has site-level data but no page rows", () => {
    ingestBingJsonl(store, SITE_ID, BING_RANK);
    const report = buildSeoAuditReport(store, INPUT);
    const missingSection = report.slice(report.indexOf("## Missing data"), report.indexOf("## Findings"));

    expect(missingSection).toContain("Bing Webmaster: no page-level data for this period. Reconciliation with the sitemap is not possible.");
    expect(missingSection).not.toContain("Bing Webmaster: no data collected");
  });

  it("lists missing Bing and Yandex data in the Missing data section, not only in reconciliation", () => {
    const report = buildSeoAuditReport(store, INPUT);
    const missingSection = report.slice(report.indexOf("## Missing data"), report.indexOf("## Findings"));

    expect(missingSection).toContain("Bing Webmaster: no data collected for this site (not set up, or no result file given). Bing is not part of the reconciliation.");
    expect(missingSection).toContain("Yandex Webmaster: no data collected for this site (not set up, or no result file given). Yandex is not part of the reconciliation.");
  });

  it("adds Yandex Metrica visits by traffic source to the traffic section", () => {
    ingestMetricaJsonl(store, SITE_ID, METRICA);

    const report = buildSeoAuditReport(store, INPUT);

    expect(report).toContain("- Yandex Metrica: 396 visits in 6 traffic source(s) for 2026-10-01 to 2026-10-31: Direct traffic (235)");
  });

  it("states GA4 traffic is not available without session-source data", () => {
    const report = buildSeoAuditReport(store, INPUT);

    expect(report).toContain("Not available: no GA4 session-source data for this period.");
  });

  it("states Search Console is not available and reports no findings without rows", () => {
    const report = buildSeoAuditReport(store, INPUT);

    expect(report).toContain("Search Console: not available for this period.");
    expect(report).toContain("No findings: Search Console data is not available.");
    expect(report).toContain("Not available: Search Console page data is missing for this period.");
  });
});

describe("validateFindings (evidence gate)", () => {
  const base: Finding = {
    id: "f",
    title: "t",
    severity: "low",
    confidence: "high",
    description: "d",
    affectedCount: 1,
    evidenceIds: [],
  };

  it("drops findings without evidence and findings citing unknown observations", () => {
    ingestGscJsonl(store, SITE_ID, GSC);
    const realId = (store.sqlite.prepare("SELECT id FROM observations LIMIT 1").get() as { id: string }).id;

    const { valid, problems } = validateFindings(store, SITE_ID, [
      { ...base, id: "none", evidenceIds: [] },
      { ...base, id: "ghost", evidenceIds: ["does-not-exist"] },
      { ...base, id: "good", evidenceIds: [realId] },
    ]);

    expect(valid.map((f) => f.id)).toEqual(["good"]);
    expect(problems).toEqual(["none: no evidence", "ghost: 1 evidence id(s) not found for this site"]);
  });
});


describe("buildSeoAudit", () => {
  it("returns the kept findings with the report", () => {
    ingestGscJsonl(store, SITE_ID, GSC);
    const audit = buildSeoAudit(store, INPUT);

    expect(audit.report).toBe(buildSeoAuditReport(store, INPUT));
    expect(audit.findings.map((f) => f.id)).toContain("gsc-zero-click-pages");
    expect(audit.dropped).toEqual([]);
  });
});

describe("data collected more than once", () => {
  const bing = (collectedAt: string, periodStart: string, impressions: number) =>
    JSON.stringify({
      run_id: collectedAt, collected_at: collectedAt, site: "https://example.com/", period_start: periodStart, period_end: "2026-10-31",
      dimensions: { date: "2026-10-05" }, metrics: { impressions, clicks: 1 },
    });

  it("counts each Bing day once, from the latest collection", () => {
    ingestBingJsonl(store, SITE_ID, bing("2026-11-01T00:00:00.000Z", "2026-10-01", 40));
    ingestBingJsonl(store, SITE_ID, bing("2026-11-02T00:00:00.000Z", "2026-10-03", 50));

    const report = buildSeoAuditReport(store, INPUT);

    expect(report).toContain("- Bing Webmaster: 50 impressions and 1 clicks over 1 day(s)");
    // Bing figures must not sit under a heading that names GA4.
    expect(report).toContain("## Traffic\n");
    expect(report).not.toContain("## Traffic (GA4)");
  });

  it("reconciles on rows of the report period when they exist, not on other overlapping periods", () => {
    ingestGscJsonl(store, SITE_ID, GSC);
    const before = reconcileSitemapWithGsc(store, SITE_ID, PERIOD.periodStart, PERIOD.periodEnd).sourcePageCount;
    const wider = GSC.replaceAll('"2026-10-01"', '"2026-09-20"').replaceAll("example.com/a", "example.com/only-in-other-period");
    ingestGscJsonl(store, SITE_ID, wider);

    const after = reconcileSitemapWithGsc(store, SITE_ID, PERIOD.periodStart, PERIOD.periodEnd);

    expect(after.sourcePageCount).toBe(before);
  });
});

describe("Bing pages and Yandex Metrica", () => {
  const page = (url: string, date: string) =>
    JSON.stringify({
      run_id: "r", collected_at: "2026-11-02T00:00:00.000Z", site: "https://example.com/", period_start: "2026-09-15", period_end: "2026-10-20",
      dimensions: { date, page: url }, metrics: { impressions: 3, clicks: 0 },
    });

  it("reconciles only Bing pages whose row date is in the period, not the whole collection window", () => {
    ingestBingJsonl(store, SITE_ID, [page("https://example.com/a", "2026-10-05"), page("https://example.com/b", "2026-09-20")].join("\n"));

    const report = buildSeoAuditReport(store, INPUT);

    expect(report).toContain("Bing Webmaster pages: 1.");
  });

  it("lists Yandex Metrica and GA4 under missing data when they have no rows", () => {
    ingestGscJsonl(store, SITE_ID, GSC);

    const report = buildSeoAuditReport(store, INPUT);
    const missing = report.slice(report.indexOf("## Missing data"), report.indexOf("## Findings"));

    expect(missing).toContain("- Yandex Metrica: no data collected for this site (not set up, or no result file given).");
    expect(missing).toContain("- GA4: no data collected for this site (not set up, or no result file given).");
  });
});

describe("traffic sources ingested for another period", () => {
  it("lists GA4 as missing for this period and leaves it out of the sources", () => {
    ingestGscJsonl(store, SITE_ID, GSC);
    ingestGa4Jsonl(store, SITE_ID, "https://example.com", GA4_SOURCES);

    const report = buildSeoAuditReport(store, { ...INPUT, periodStart: "2026-11-01", periodEnd: "2026-11-30" });

    expect(report).toContain("- GA4: no data for this period.");
    expect(report).toMatch(/Sources in this report: (?:(?!GA4)[^\n])*Not included:[^\n]*GA4/);
  });
});
