// Two sites in one database. The invariant: adding the second site's data changes nothing in any report of the first.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openStore, upsertSite, type Store } from "./db/store.js";
import { buildFixKit } from "./fixes.js";
import { ingestImageReport } from "./images.js";
import { ingestBingLinks, ingestCommonCrawlRank, inboundLinkLines } from "./inbound.js";
import { ingestBingJsonl } from "./ingest/bing.js";
import { ingestCrawlJsonl } from "./ingest/crawl.js";
import { ingestGa4Jsonl } from "./ingest/ga4.js";
import { deriveCrawlObservations, ingestAccessReport } from "./ingest/geo.js";
import { ingestGscJsonl } from "./ingest/gsc.js";
import { ingestMetricaJsonl } from "./ingest/metrica.js";
import { ingestSitemapJsonl } from "./ingest/sitemap.js";
import { ingestYandexWebmasterJsonl } from "./ingest/yandex-webmaster.js";
import { buildCrawlDiff } from "./report/diff.js";
import { buildFullAudit } from "./report/full-audit.js";
import { buildGeoReport } from "./report/geo-audit.js";
import { buildSeoAuditReport } from "./report/seo-audit.js";
import { buildTechnicalReport } from "./report/technical-audit.js";
import { generateSitemap } from "./sitemap-generate.js";
import { ingestTransportReport } from "./transport.js";

const A = { id: "site-a", host: "a.example" };
const B = { id: "site-b", host: "b.example" };
type Site = typeof A;

// The shared fixtures, moved to the site's own host. B also differs in content, so a leak shows as a changed value.
const fixture = (name: string, site: Site) => {
  const text = readFileSync(new URL(`../tests/fixtures/${name}`, import.meta.url), "utf8").replace(/(www\.)?example\.com/g, site.host);
  return site === B ? text.replaceAll('"title": "', '"title": "B ').replaceAll('"clicks":', '"clicks":7') : text;
};
const runOf = (jsonl: string) => (JSON.parse(jsonl.split("\n")[0] as string) as { run_id: string }).run_id;
const otherRun = (jsonl: string, suffix: string) => jsonl.replaceAll(runOf(jsonl), `${runOf(jsonl)}-${suffix}`);

let dir: string;
let store: Store;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "core-two-sites-"));
  store = openStore(join(dir, "two.sqlite"));
});

afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

function addSite(site: Site): { first: string; second: string } {
  const origin = `https://${site.host}`;
  upsertSite(store, { id: site.id, name: site.host, canonicalOrigin: origin, sitemapUrl: null, urlCap: 500, createdAt: "2026-11-05T09:00:00.000Z" });
  ingestSitemapJsonl(store, site.id, fixture("sitemap/index-run.jsonl", site));
  // the run id is the primary key of a run, so each site and each run needs its own
  const first = otherRun(fixture("geo/site-run.jsonl", site), site.id);
  const second = otherRun(first, "later");
  ingestCrawlJsonl(store, site.id, first, null);
  ingestCrawlJsonl(store, site.id, second.replaceAll('"status": 200', '"status": 404'), null);
  deriveCrawlObservations(store, site.id, runOf(first));
  ingestAccessReport(store, site.id, fixture("geo/access.json", site));
  ingestGscJsonl(store, site.id, fixture("gsc/period-run.jsonl", site));
  ingestGa4Jsonl(store, site.id, origin, fixture("ga4/pages-2026-10.jsonl", site));
  ingestGa4Jsonl(store, site.id, origin, fixture("ga4/sources-2026-10.jsonl", site));
  ingestBingJsonl(store, site.id, fixture("bing/pages.jsonl", site));
  ingestBingJsonl(store, site.id, fixture("bing/rank-2026-10.jsonl", site));
  ingestYandexWebmasterJsonl(store, site.id, fixture("yandex/in-search.jsonl", site));
  ingestMetricaJsonl(store, site.id, fixture("metrica/traffic-2026-10.jsonl", site));
  ingestImageReport(store, site.id, JSON.stringify({ ok: true, collectedAt: "2026-11-05T10:00:00.000Z", data: { found: 1, images: [{ url: `${origin}/big.jpg`, status: 200, bytes: 900_000, contentType: "image/jpeg" }], skipped: [] } }));
  ingestBingLinks(store, site.id, `${JSON.stringify({ collected_at: "2026-11-05T10:00:00.000Z", site: `${origin}/`, total_pages: 1, targets: [{ url: `${origin}/a`, count: site === B ? 40 : 4, sources: [] }] })}\n`);
  ingestCommonCrawlRank(store, site.id, JSON.stringify({ collectedAt: "2026-11-05T10:00:00.000Z", data: { domain: site.host, release: "r", found: true, harmonicRank: 1, pageRankRank: 2, hosts: 1, lastRankRead: 1, complete: false } }));
  return { first: runOf(first), second: runOf(second) };
}

function reports(site: Site, runs: { first: string; second: string }): Record<string, string> {
  const origin = `https://${site.host}`;
  const base = { siteId: site.id, origin };
  const period = { periodStart: "2026-10-01", periodEnd: "2026-10-31" };
  return {
    technical: buildTechnicalReport(store, { ...base, runId: runs.first }),
    geo: buildGeoReport(store, { ...base, runId: runs.first }),
    seo: buildSeoAuditReport(store, { ...base, ...period }),
    full: JSON.stringify(buildFullAudit(store, { ...base, ...period, runId: runs.first, mode: "deep", diffFrom: runs.second, generatedAt: "2026-11-06T00:00:00.000Z" })),
    diff: buildCrawlDiff(store, { ...base, fromRunId: runs.first, toRunId: runs.second }),
    fixes: JSON.stringify(buildFixKit(store, { ...base, runIds: [runs.first] })),
    inbound: inboundLinkLines(store, site.id, origin).join("\n"),
    sitemap: generateSitemap(store, site.id, runs.first).xml,
  };
}

describe("two sites in one database", () => {
  it("leaves every report of the first site unchanged when a second site is added", () => {
    const runsA = addSite(A);
    const alone = reports(A, runsA);

    const runsB = addSite(B);
    const together = reports(A, runsA);

    for (const name of Object.keys(alone)) expect(together[name], name).toEqual(alone[name]);
    for (const [name, text] of Object.entries(reports(B, runsB))) expect(text, name).not.toContain(A.host);
  });

  it("refuses a snapshot that belongs to the other site, and stores nothing from it", () => {
    addSite(A);
    addSite(B);
    const transport = JSON.stringify({ collectedAt: "2026-11-05T10:00:00.000Z", data: { origin: `https://${B.host}`, tls: { valid: true, expires: null, error: null }, headers: null, httpToHttps: null, alternateHost: null } });
    const count = () => store.sqlite.prepare("SELECT (SELECT COUNT(*) FROM pages) + (SELECT COUNT(*) FROM observations) + (SELECT COUNT(*) FROM crawl_runs)").pluck().get();
    const before = count();

    const foreign = [
      () => ingestSitemapJsonl(store, A.id, fixture("sitemap/index-run.jsonl", B)),
      () => ingestCrawlJsonl(store, A.id, otherRun(fixture("geo/site-run.jsonl", B), "wrong"), null),
      () => ingestAccessReport(store, A.id, fixture("geo/access.json", B)),
      () => ingestTransportReport(store, A.id, transport),
    ];

    for (const ingest of foreign) expect(ingest).toThrow(`belongs to https://${B.host}`);
    expect(count()).toBe(before);
  });
});
