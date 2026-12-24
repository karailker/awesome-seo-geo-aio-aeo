import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openStore, upsertSite, type Store } from "../db/store.js";
import { ingestGscJsonl } from "../ingest/gsc.js";
import { clickGaps, isGap, type SearchRow } from "./opportunities.js";
import { buildSeoAudit } from "./seo-audit.js";

const row = (key: string, impressions: number, clicks: number, position = 3): SearchRow => ({ key, impressions, clicks, position, ids: [`${key}-id`] });
// Rows at one position whose click rate is 4%.
const usual = (count: number, position = 3) => Array.from({ length: count }, (_, i) => row(`usual ${i}`, 100, 4, position));
const listed = (rows: SearchRow[]) => clickGaps(rows, 100).filter(isGap).map((r) => r.key);

describe("clickGaps", () => {
  it("measures the clicks missing against the median rate at the same position", () => {
    const [gap] = clickGaps([row("low", 1000, 10), ...usual(9)], 100);

    expect(gap).toMatchObject({ key: "low", band: 3, rows: 10, rate: 0.04, gap: 30 });
  });

  it("scores a position with ten rows and not one with nine", () => {
    expect(listed([row("low", 1000, 10), ...usual(9)])).toEqual(["low"]);
    expect(clickGaps([row("low", 1000, 10), ...usual(8)], 100)[0]).toMatchObject({ rows: 9, rate: null, gap: null });
  });

  it("lists a gap of exactly two square roots of the usual clicks and nothing smaller", () => {
    expect(listed([row("at limit", 100, 0), row("under", 100, 1), ...usual(9)])).toEqual(["at limit"]);
    expect(listed([row("large under", 1000, 28), row("large over", 1000, 27), ...usual(9)])).toEqual(["large over"]);
  });

  it("leaves rows under the impression minimum out of the list and out of the median", () => {
    const rows = [row("small", 99, 0), row("low", 1000, 10), ...usual(8)];

    expect(clickGaps(rows, 100).map((r) => r.key)).not.toContain("small");
    expect(listed(rows)).toEqual([]);
  });

  it("does not compare rows of different positions", () => {
    expect(listed([row("low", 1000, 10, 4), ...usual(12)])).toEqual([]);
  });

  it("lists nothing where the usual rate is zero", () => {
    expect(listed(Array.from({ length: 12 }, (_, i) => row(`q${i}`, 500, 0, 15)))).toEqual([]);
  });

  it("ranks by the gap, then by name", () => {
    expect(listed([row("b", 1000, 10), row("a", 1000, 10), row("largest", 5000, 20), ...usual(9)])).toEqual(["largest", "a", "b"]);
  });
});

describe("Opportunities section of the SEO audit", () => {
  const INPUT = { siteId: "site-1", origin: "https://example.com", periodStart: "2026-10-01", periodEnd: "2026-10-31" };
  let dir: string;
  let store: Store;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "core-opportunities-"));
    store = openStore(join(dir, "db.sqlite"));
    upsertSite(store, { id: INPUT.siteId, name: "Example", canonicalOrigin: INPUT.origin, sitemapUrl: null, urlCap: 500, createdAt: "2026-11-05T09:00:00.000Z" });
  });
  afterEach(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const line = (dimension: "page" | "query", key: string, impressions: number, clicks: number, position: number) =>
    JSON.stringify({ run_id: "r", collected_at: "2026-11-02T00:00:00.000Z", site: "sc-domain:example.com", period_start: INPUT.periodStart, period_end: INPUT.periodEnd, dimensions: { [dimension]: key }, clicks, impressions, ctr: clicks / impressions, position });
  const usualQueries = Array.from({ length: 9 }, (_, i) => line("query", `usual ${i}`, 100, 4, 3));
  const audit = (lines: string[], brandTerms?: string[]) => {
    ingestGscJsonl(store, INPUT.siteId, lines.join("\n"));
    const { report, findings } = buildSeoAudit(store, { ...INPUT, brandTerms });
    return { section: report.slice(report.indexOf("## Opportunities"), report.indexOf("## Query intent")), finding: findings.find((f) => f.id === "gsc-click-gap") };
  };
  const idsOf = (key: string) =>
    (store.sqlite.prepare("SELECT id FROM observations WHERE entity_id = ? AND metric != 'ctr' ORDER BY id").all(key) as { id: string }[]).map((r) => r.id);

  it("ranks a query with its numbers and cites its clicks, impressions and position", () => {
    const { section, finding } = audit([line("query", "blue widget", 1000, 10, 3.2), ...usualQueries]);

    expect(section).toContain('1. "blue widget": 30 clicks under the usual rate. 1000 impressions, 10 clicks (1.0%), position 3.2; median of the 10 queries at position 3: 4.0%.');
    for (const id of idsOf("blue widget")) expect(section).toContain(id);
    expect([...(finding?.evidenceIds ?? [])].sort()).toEqual(idsOf("blue widget"));
    expect(finding).toMatchObject({ affectedCount: 1, basis: "inferred" });
  });

  it("names the zero-click pages and near-first-page queries that got no score, with the reason", () => {
    const { section, finding } = audit([line("page", "https://example.com/a", 200, 0, 4), line("query", "red widget", 300, 1, 12)]);

    expect(section).toContain("- https://example.com/a: 200 impressions, 0 clicks (0.0%), position 4.0. Not scored: 1 of the 10 pages needed at position 4.");
    expect(section).toContain('- "red widget": 300 impressions, 1 clicks (0.3%), position 12.0. Not scored: 1 of the 10 queries needed at position 12.');
    expect(finding).toBeUndefined();
  });

  it("keeps brand queries out of the ranking and the median", () => {
    const { section, finding } = audit([line("query", "acme login", 1000, 10, 3), line("query", "acme shop", 200, 1, 9), ...usualQueries], ["acme"]);

    expect(finding).toBeUndefined();
    expect(section).toContain('- "acme shop": 200 impressions, 1 clicks (0.5%), position 9.0. Not scored: brand query.');
  });

  it("lists a query once when it has a gap and is near the first page", () => {
    const { section } = audit([line("query", "blue widget", 1000, 10, 9), ...Array.from({ length: 9 }, (_, i) => line("query", `usual ${i}`, 100, 4, 9))]);

    expect(section.match(/"blue widget"/g)).toHaveLength(1);
    expect(section).toContain('- "usual 0": 100 impressions, 4 clicks (4.0%), position 9.0. Scored, no gap: not clearly under the usual rate for position 9.');
  });

  it("says so when there are no Search Console rows", () => {
    expect(audit([]).section).toContain("Not scored: no Search Console page or query rows for this period.");
  });
});
