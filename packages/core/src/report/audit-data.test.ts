import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openStore, upsertSite, type Store } from "../db/store.js";
import { ingestCrawlJsonl } from "../ingest/crawl.js";
import { deriveCrawlObservations, ingestAccessReport } from "../ingest/geo.js";
import { ingestGscJsonl } from "../ingest/gsc.js";
import { validateAuditData, type AuditData } from "./audit-data.js";
import { buildFullAudit } from "./full-audit.js";

const RUN = readFileSync(new URL("../../tests/fixtures/geo/site-run.jsonl", import.meta.url), "utf8");
const ACCESS = readFileSync(new URL("../../tests/fixtures/geo/access.json", import.meta.url), "utf8");
const GSC = readFileSync(new URL("../../tests/fixtures/gsc/period-run.jsonl", import.meta.url), "utf8");
const ORIGIN = "https://example.com";
const runId = JSON.parse(RUN.split("\n")[0] as string).run_id as string;

let dir: string;
let store: Store;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "core-auditdata-"));
  store = openStore(join(dir, "a.sqlite"));
  upsertSite(store, { id: "s", name: "Example", canonicalOrigin: ORIGIN, sitemapUrl: null, urlCap: 500, createdAt: "2026-11-05T09:00:00.000Z" });
  ingestCrawlJsonl(store, "s", RUN, null);
  ingestAccessReport(store, "s", ACCESS);
  deriveCrawlObservations(store, "s", runId);
  ingestGscJsonl(store, "s", GSC);
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const base = { siteId: "s", origin: ORIGIN, runId, mode: "deep" as const, periodStart: "2026-10-01", periodEnd: "2026-10-31", generatedAt: "2026-12-10T08:00:00.000Z" };
const build = (): AuditData => JSON.parse(JSON.stringify(buildFullAudit(store, base).data));

describe("audit data envelope", () => {
  it("describes the run, the period and the generation time in meta", () => {
    const data = build();

    expect(data.meta).toEqual({ origin: ORIGIN, runIds: [runId], period: { start: "2026-10-01", end: "2026-10-31" }, mode: "deep", generatedAt: "2026-12-10T08:00:00.000Z" });
  });

  it("sets the period to null when none was given", () => {
    const { data } = buildFullAudit(store, { ...base, periodStart: undefined, periodEnd: undefined });

    expect(data.meta.period).toBeNull();
    expect(data.missing.some((m) => m.source === "seo")).toBe(true);
  });

  it("holds every technical fact, every geo and seo finding and one ranked attention item for each", () => {
    const data = build();

    expect(data.technical.facts.length).toBeGreaterThan(0);
    expect(data.findings.some((f) => f.source === "geo")).toBe(true);
    expect(data.findings.some((f) => f.source === "seo")).toBe(true);
    expect(data.attention).toHaveLength(data.technical.facts.length + data.findings.length);
  });

  it("gives a withheld reason instead of a score when pages lack signals", () => {
    const { technical } = build();

    expect(technical.score).toBeNull();
    expect(technical.withheld).toContain("without page signals");
  });

  it("passes the validator", () => {
    const result = validateAuditData(build());

    expect(result.ok).toBe(true);
  });
});

describe("validateAuditData", () => {
  const errorsOf = (data: unknown): string[] => {
    const r = validateAuditData(data);
    return r.ok ? [] : r.errors;
  };

  it("rejects a medium finding without evidence", () => {
    const data = build();
    const f = data.findings.find((x) => x.severity !== "info") as AuditData["findings"][number];
    f.evidenceIds = [];

    expect(errorsOf(data).join("\n")).toContain("has no evidence id");
  });

  it("rejects an unknown severity", () => {
    const data = build();
    (data.technical.facts[0] as { severity: string }).severity = "critical";

    expect(errorsOf(data).join("\n")).toContain("technical.facts.0.severity");
  });

  it("rejects a negative or fractional count", () => {
    const data = build();
    (data.technical.facts[0] as { count: number }).count = -1;
    (data.technical.facts[1] as { count: number }).count = 1.5;

    const errors = errorsOf(data).join("\n");
    expect(errors).toContain("technical.facts.0.count");
    expect(errors).toContain("technical.facts.1.count");
  });

  it("rejects an attention list that does not match the facts and findings", () => {
    const data = build();
    data.attention.pop();

    expect(errorsOf(data).join("\n")).toContain("attention:");
  });

  it("rejects an attention list that is not ranked by severity", () => {
    const data = build();
    data.attention.reverse();

    expect(errorsOf(data).join("\n")).toContain("not ranked by severity");
  });

  it("rejects an action plan entry whose count differs from its fact", () => {
    const data = build();
    expect(data.actionPlan.length).toBeGreaterThan(0);
    (data.actionPlan[0] as { count: number }).count += 1;

    expect(errorsOf(data).join("\n")).toContain("differs from the fact");
  });

  it("rejects a score together with a withheld reason", () => {
    const data = build();
    data.technical.score = 80;

    expect(errorsOf(data).join("\n")).toContain("exactly one of score and withheld");
  });
});
