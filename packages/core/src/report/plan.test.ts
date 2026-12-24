import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openStore, upsertSite, type Store } from "../db/store.js";
import { ingestCrawlJsonl } from "../ingest/crawl.js";
import { deriveCrawlObservations, ingestAccessReport } from "../ingest/geo.js";
import { ingestGscJsonl } from "../ingest/gsc.js";
import { ingestTransportReport } from "../transport.js";
import { buildFullAudit } from "./full-audit.js";
import { buildPlan, renderPlan, validatePlanData } from "./plan.js";

const RUN = readFileSync(new URL("../../tests/fixtures/geo/site-run.jsonl", import.meta.url), "utf8");
const ACCESS = readFileSync(new URL("../../tests/fixtures/geo/access.json", import.meta.url), "utf8");
const GSC = readFileSync(new URL("../../tests/fixtures/gsc/period-run.jsonl", import.meta.url), "utf8");
const SITE_ID = "site-1";
const ORIGIN = "https://example.com";
const runId = JSON.parse(RUN.split("\n")[0] as string).run_id as string;

let dir: string;
let store: Store;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "core-plan-"));
  store = openStore(join(dir, "plan.sqlite"));
  upsertSite(store, { id: SITE_ID, name: "Example", canonicalOrigin: ORIGIN, sitemapUrl: null, urlCap: 500, createdAt: "2026-11-05T09:00:00.000Z" });
  ingestCrawlJsonl(store, SITE_ID, RUN, null);
  ingestAccessReport(store, SITE_ID, ACCESS);
  ingestTransportReport(store, SITE_ID, JSON.stringify({ collectedAt: "2026-11-05T10:00:00.000Z", data: {
    origin: ORIGIN, tls: { valid: true, expires: "2027-11-05T00:00:00Z", error: null }, headers: null,
    httpToHttps: { status: 200, location: null, redirectsToHttps: false }, alternateHost: null,
  } }));
  deriveCrawlObservations(store, SITE_ID, runId);
  ingestGscJsonl(store, SITE_ID, GSC);
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const audit = () => buildFullAudit(store, { siteId: SITE_ID, origin: ORIGIN, runId, mode: "deep", periodStart: "2026-10-01", periodEnd: "2026-10-31" }).data;

describe("technical facts in the audit data", () => {
  it("name the crawl rows or observations they were counted from", () => {
    const facts = audit().technical.facts;
    const rowIds = new Set((store.sqlite.prepare("SELECT id FROM crawl_results UNION SELECT id FROM observations").all() as { id: string }[]).map((r) => r.id));

    for (const fact of facts.filter((f) => f.severity !== "info")) {
      expect(fact.evidenceIds?.length, fact.id).toBeGreaterThan(0);
      expect(fact.evidenceIds?.every((id) => rowIds.has(id)), fact.id).toBe(true);
    }
    expect(facts.some((f) => f.id === "technical-http-not-redirected")).toBe(true);
  });
});

describe("buildPlan", () => {
  it("plans every fact and finding above information level, once, with its evidence and an empty owner", () => {
    const data = audit();
    const plan = buildPlan(data, "2027-01-04");
    const expected = [
      ...data.technical.facts.filter((f) => f.severity !== "info").map((f) => `technical:${f.id}`),
      ...data.findings.filter((f) => f.severity !== "info").map((f) => `${f.source}:${f.id}`),
    ];

    expect(plan.items.map((i) => `${i.source}:${i.id}`).sort()).toEqual(expected.sort());
    expect(plan.items.every((i) => i.owner === "" && i.evidenceIds.length > 0 && i.fix && i.verify)).toBe(true);
    expect(plan.items.filter((i) => i.fix.startsWith("see the"))).toEqual([]);
  });

  it("puts high severity in 30 days, medium in 60 and low in 90, the most affected first", () => {
    const plan = buildPlan(audit(), "2027-01-04");

    expect(plan.buckets).toEqual([{ days: 30, due: "2027-02-03" }, { days: 60, due: "2027-03-05" }, { days: 90, due: "2027-04-04" }]);
    for (const item of plan.items) expect(item.days).toBe({ high: 30, medium: 60, low: 90 }[item.severity]);
    const order = plan.items.map((i) => [i.days, -i.affected] as const);
    expect([...order].sort((a, b) => a[0] - b[0] || a[1] - b[1])).toEqual(order);
  });

  it("renders every item under its bucket in Markdown", () => {
    const plan = buildPlan(audit(), "2027-01-04");
    const text = renderPlan(plan);

    expect(text).toContain("## Days 1-30 (due 2027-02-03)");
    for (const item of plan.items) expect(text).toContain(`(${item.id})`);
  });
});

describe("validatePlanData", () => {
  it("rejects an item that traces to no finding, and one in the wrong bucket", () => {
    const data = audit();
    const plan = buildPlan(data, "2027-01-04");
    const [first, ...rest] = plan.items as [(typeof plan.items)[number], ...typeof plan.items];

    expect(validatePlanData(plan, data)).toEqual({ ok: true, data: plan });
    const unknown = validatePlanData({ ...plan, items: [{ ...first, id: "made-up" }, ...rest] }, data);
    expect(unknown.ok === false && unknown.errors.join("\n")).toContain("made-up");
    const moved = validatePlanData({ ...plan, items: [{ ...first, days: first.days === 90 ? 30 : 90 }, ...rest] }, data);
    expect(moved.ok === false && moved.errors.join("\n")).toContain("bucket");
  });
});
