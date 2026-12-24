// Evaluation (docs/EVALUATION.md): runs the GEO and SEO reports on the golden dataset and compares the findings with
// the hand-written expected sets. Reports precision and recall per finding category, checks that every finding has
// evidence, and checks that a second run gives identical results. Run with: corepack pnpm evaluate
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openStore, upsertSite, type Store } from "./db/store.js";
import { ingestCrawlJsonl } from "./ingest/crawl.js";
import { deriveCrawlObservations, ingestAccessReport } from "./ingest/geo.js";
import { ingestGscJsonl } from "./ingest/gsc.js";
import { buildGeoAudit } from "./report/geo-audit.js";
import { buildSeoAudit } from "./report/seo-audit.js";
import { buildTechnicalAudit } from "./report/technical-audit.js";
import type { Finding } from "./analysis/evidence.js";
import { ingestImageReport } from "./images.js";
import { DEFAULT_THRESHOLDS, monitor, type Observed } from "./monitor.js";
import { decide, loadFacts, type Claim } from "./verify-external.js";

type GoldenPage = {
  path: string;
  words: number | null;
  headings: number[];
  signals?: Record<string, unknown>;
  structured?: { type: string | null; item: Record<string, unknown> }[];
  status?: number | null;
  contentType?: string;
  rendered?: boolean;
  jsonldErrors?: number;
  robots?: boolean;
  errors?: { code: string; message: string; retryable: boolean }[];
};
type GscRow = { key: string; clicks: number; impressions: number; ctr: number; position: number };
type TechnicalPage = { path: string; hreflang?: [string, string][]; title?: string; canonical?: string; finalPath?: string; doc?: Record<string, unknown>; signals?: Record<string, unknown> };
// What the crawler records for a document with nothing wrong. A case overrides only what it is about.
const CLEAN_DOC = {
  doctype: true, charset: "utf-8", lang: true, duplicate_tags: 0, meta_refresh: false, frames: 0, deprecated_tags: [], og_url: null,
  http_links: 0, generic_anchors: 0, mixed_content: 0, dom_depth: 8, dom_width: 8, placeholder: false, ai_directive: false, title_share: 1, description_share: 1,
};
type Golden = {
  origin: string;
  monitor: { before: Observed; now: Observed };
  verify: {
    pages: (GoldenPage & { title?: string; description?: string; canonical?: string; redirectTo?: string })[];
    sitemap: string[];
    access: Record<string, unknown>;
    headers: Record<string, string | null>;
    cases: { id: string; claim: Record<string, unknown>; expect: string; bare?: boolean }[];
  };
  pages: GoldenPage[];
  access: { agents: unknown[]; sampleSize: number; llmsTxt: { present: boolean; valid: boolean }; agentReadiness: unknown };
  gsc: { period: [string, string]; pages: GscRow[]; queries: GscRow[]; pageQueries: (Omit<GscRow, "key"> & { page: string; query: string })[] };
  technical: { pages: TechnicalPage[]; images: { url: string; status: number; bytes: number | null; contentType: string }[]; expected: Record<string, number> };
  expected: { geo: Record<string, string[]>; seo: Record<string, string[]> };
};

const GOLDEN = JSON.parse(readFileSync(new URL("../tests/evaluation/golden.json", import.meta.url), "utf8")) as Golden;
const SITE_ID = "golden-site";
const RUN = "golden-run";
const THRESHOLD = 1; // the rules are deterministic: any miss or extra finding is a defect (docs/EVALUATION.md)

const crawlRecord = (p: GoldenPage): string =>
  JSON.stringify({
    run_id: RUN, fetched_at: "2026-11-05T10:00:00.000Z", url: GOLDEN.origin + p.path, status: p.status === undefined ? 200 : p.status,
    final_url: GOLDEN.origin + p.path, redirect_chain: [], content_type: p.contentType ?? "text/html", title: "T", meta_description: null,
    canonical: GOLDEN.origin + p.path, lang: "en", hreflang: [], headings: p.headings.map((level) => ({ level, text: "h" })),
    word_count: p.words, content_hash: `sha256:${p.path}`, structured_data: (p.structured ?? []).map((s) => ({ syntax: "json-ld", ...s })),
    jsonld_syntax_errors: p.jsonldErrors ?? 0, signals: p.signals ?? null, robots_allowed: p.robots ?? true, raw_html_path: null, rendered: p.rendered ?? false, errors: p.errors ?? [],
  });

const gscLine = (dimensions: Record<string, string>, r: Omit<GscRow, "key">): string =>
  JSON.stringify({
    run_id: "golden-gsc", collected_at: "2026-11-05T10:00:00.000Z", site: "sc-domain:golden.example", period_start: GOLDEN.gsc.period[0],
    period_end: GOLDEN.gsc.period[1], dimensions, clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position,
  });

type Result = { geo: Record<string, string[]>; seo: Record<string, string[]>; reports: string[]; evidence: { id: string; count: number }[]; dropped: string[] };

function runOnce(): Result {
  const dir = mkdtempSync(join(tmpdir(), "core-eval-"));
  const store: Store = openStore(join(dir, "eval.sqlite"));
  try {
    upsertSite(store, { id: SITE_ID, name: "Golden", canonicalOrigin: GOLDEN.origin, sitemapUrl: null, urlCap: 500, createdAt: "2026-11-05T09:00:00.000Z" });
    ingestCrawlJsonl(store, SITE_ID, GOLDEN.pages.map(crawlRecord).join("\n"), null);
    ingestAccessReport(store, SITE_ID, JSON.stringify({ data: { siteRoot: GOLDEN.origin, robots: "readable", sampleSize: GOLDEN.access.sampleSize, agents: GOLDEN.access.agents, llmsTxt: GOLDEN.access.llmsTxt, agentReadiness: GOLDEN.access.agentReadiness } }));
    deriveCrawlObservations(store, SITE_ID, RUN);
    ingestGscJsonl(store, SITE_ID, [...GOLDEN.gsc.pages.map((r) => gscLine({ page: r.key }, r)), ...GOLDEN.gsc.queries.map((r) => gscLine({ query: r.key }, r)), ...GOLDEN.gsc.pageQueries.map((r) => gscLine({ page: r.page, query: r.query }, r))].join("\n"));

    const geo = buildGeoAudit(store, { siteId: SITE_ID, origin: GOLDEN.origin, runId: RUN });
    const seo = buildSeoAudit(store, { siteId: SITE_ID, origin: GOLDEN.origin, periodStart: GOLDEN.gsc.period[0], periodEnd: GOLDEN.gsc.period[1] });

    // A finding's affected set: the entities of the observations it cites.
    const entityOf = store.sqlite.prepare("SELECT entity_id AS e FROM observations WHERE id = ? AND site_id = ?");
    const sets = (findings: Finding[], strip: boolean): Record<string, string[]> =>
      Object.fromEntries(
        findings.map((f) => [
          f.id,
          [...new Set(f.evidenceIds.map((id) => (entityOf.get(id, SITE_ID) as { e: string }).e))]
            .map((e) => (e === GOLDEN.origin ? "SITE" : strip && e.startsWith(GOLDEN.origin) ? e.slice(GOLDEN.origin.length) : e))
            .sort(),
        ]),
      );

    return {
      geo: sets(geo.findings, true),
      seo: sets(seo.findings, false),
      reports: [geo.report, seo.report],
      evidence: [...geo.findings, ...seo.findings].map((f) => ({ id: f.id, count: f.evidenceIds.length })),
      dropped: [...geo.dropped, ...seo.dropped],
    };
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

// The technical audit lists counted facts, not findings with evidence, so these cases are compared by count.
// ponytail: a swapped pair of pages would keep the count; score per URL when facts carry their URLs.
const technicalRecord = (p: TechnicalPage): string =>
  JSON.stringify({
    ...(JSON.parse(crawlRecord({ path: p.path, words: 500, headings: [1] })) as Record<string, unknown>),
    title: p.title ?? `A descriptive page title for ${p.path}`,
    meta_description: "d",
    // Title and description length are judged only on pages with recorded signals, as every real crawl has.
    signals: { meta_robots: null, x_robots_tag: null, viewport: true, og: { title: true, description: true, image: true }, images: { total: 0, missing_alt: 0, missing_dimensions: 0, lazy: 0 }, links_without_text: 0, header_charset: "utf-8", html_bytes: 100, ...p.signals, doc: { ...CLEAN_DOC, ...p.doc } },
    hreflang: (p.hreflang ?? []).map(([lang, path]) => ({ lang, href: GOLDEN.origin + path })),
    canonical: GOLDEN.origin + (p.canonical ?? p.path),
    final_url: GOLDEN.origin + (p.finalPath ?? p.path),
    redirect_chain: p.finalPath ? [{ from: GOLDEN.origin + p.path, status: 301, to: GOLDEN.origin + p.finalPath }] : [],
  });

function technicalFacts(): Record<string, number> {
  const dir = mkdtempSync(join(tmpdir(), "core-eval-technical-"));
  const store: Store = openStore(join(dir, "eval.sqlite"));
  try {
    upsertSite(store, { id: SITE_ID, name: "Golden", canonicalOrigin: GOLDEN.origin, sitemapUrl: null, urlCap: 500, createdAt: "2026-11-05T09:00:00.000Z" });
    ingestCrawlJsonl(store, SITE_ID, GOLDEN.technical.pages.map(technicalRecord).join("\n"), null);
    ingestImageReport(store, SITE_ID, JSON.stringify({ collectedAt: "2026-11-05T10:05:00.000Z", data: { found: GOLDEN.technical.images.length, images: GOLDEN.technical.images, skipped: [] } }));
    const { facts } = buildTechnicalAudit(store, { siteId: SITE_ID, origin: GOLDEN.origin, runId: RUN });
    return Object.fromEntries(facts.map((f) => [f.id, f.count]));
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

type Score = { category: string; tp: number; fp: number; fn: number; precision: number; recall: number };

function score(expected: Record<string, string[]>, actual: Record<string, string[]>): Score[] {
  return [...new Set([...Object.keys(expected), ...Object.keys(actual)])].sort().map((category) => {
    const want = new Set(expected[category] ?? []);
    const got = new Set(actual[category] ?? []);
    const tp = [...got].filter((x) => want.has(x)).length;
    const fp = got.size - tp;
    const fn = want.size - tp;
    return { category, tp, fp, fn, precision: got.size === 0 ? (want.size === 0 ? 1 : 0) : tp / got.size, recall: want.size === 0 ? 1 : tp / want.size };
  });
}

function scoreCounts(expected: Record<string, number>, actual: Record<string, number>): Score[] {
  return [...new Set([...Object.keys(expected), ...Object.keys(actual)])].sort().map((category) => {
    const want = expected[category] ?? 0;
    const got = actual[category] ?? 0;
    const tp = Math.min(want, got);
    return { category, tp, fp: got - tp, fn: want - tp, precision: got === 0 ? (want === 0 ? 1 : 0) : tp / got, recall: want === 0 ? 1 : tp / want };
  });
}

function monitorAlerts(): Record<string, string[]> {
  const { before, now } = GOLDEN.monitor;
  const baseline = monitor(GOLDEN.origin, null, before, DEFAULT_THRESHOLDS, "2026-10-01T00:00:00Z").state;
  const out: Record<string, string[]> = {};
  for (const a of monitor(GOLDEN.origin, baseline, now, DEFAULT_THRESHOLDS, "2026-11-01T00:00:00Z").alerts) (out[`monitor-${a.kind}`] ??= []).push(a.target);
  return out;
}

function verifyScores(): Score[] {
  const { pages, sitemap, access, headers, cases } = GOLDEN.verify;
  const at = (path: string): string => GOLDEN.origin + path;
  const dir = mkdtempSync(join(tmpdir(), "core-eval-verify-"));
  const store: Store = openStore(join(dir, "eval.sqlite"));
  try {
    upsertSite(store, { id: SITE_ID, name: "Golden", canonicalOrigin: GOLDEN.origin, sitemapUrl: null, urlCap: 500, createdAt: "2026-11-05T09:00:00.000Z" });
    const records = pages.map((p) => JSON.stringify({
      ...(JSON.parse(crawlRecord(p)) as Record<string, unknown>),
      title: p.title ?? `Title of ${p.path}`,
      meta_description: p.description ?? null,
      canonical: at(p.canonical ?? p.path),
      final_url: at(p.redirectTo ?? p.path),
      redirect_chain: p.redirectTo ? [{ from: at(p.path), status: 301, to: at(p.redirectTo) }] : [],
    }));
    ingestCrawlJsonl(store, SITE_ID, records.join("\n"), null);
    for (const path of sitemap) store.sqlite.prepare("UPDATE pages SET source = 'sitemap' WHERE url = ?").run(at(path));
    const facts = loadFacts(store, SITE_ID, GOLDEN.origin, {
      access: JSON.stringify({ data: { siteRoot: GOLDEN.origin, ...access } }),
      transport: JSON.stringify({ data: { origin: GOLDEN.origin, headers } }),
    });
    const bare = { ...facts, sitemap: [], access: null, transport: null };
    const got = new Map(cases.map((c) => {
      const claim = { ...c.claim };
      for (const key of ["url", "other", "equals"]) if (typeof claim[key] === "string") claim[key] = at(claim[key] as string);
      return [c.id, decide(claim as Claim, c.bare ? bare : facts).verdict as string];
    }));
    const sets = (verdictOf: (c: (typeof cases)[number]) => string): Record<string, string[]> =>
      Object.fromEntries(["confirmed", "contradicted", "not checkable"].map((v) => [`verify-${v.replace(" ", "-")}`, cases.filter((c) => verdictOf(c) === v).map((c) => c.id)]));
    return score(sets((c) => c.expect), sets((c) => got.get(c.id) as string));
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

const first = runOnce();
const scores = [...score(GOLDEN.expected.geo, first.geo), ...score(GOLDEN.expected.seo, first.seo), ...scoreCounts(GOLDEN.technical.expected, technicalFacts()), ...score(GOLDEN.expected.monitor, monitorAlerts()), ...verifyScores()];

describe("evaluation on the golden dataset", () => {
  it("prints precision and recall per finding category", () => {
    const rows = scores.map((s) => `${s.category.padEnd(32)} tp ${s.tp}  fp ${s.fp}  fn ${s.fn}  precision ${s.precision.toFixed(2)}  recall ${s.recall.toFixed(2)}`);
    console.log(`\nEvaluation: ${scores.length} finding categories, ${GOLDEN.pages.length} pages, ${GOLDEN.technical.pages.length} technical pages, ${GOLDEN.gsc.pages.length} Search Console pages, ${GOLDEN.gsc.queries.length} queries\n${rows.join("\n")}\n`);
    expect(scores.length).toBeGreaterThan(0);
  });

  it.each(scores.map((s) => [s.category, s] as const))("%s: precision and recall are at least the documented threshold", (_category, s) => {
    expect({ precision: s.precision, recall: s.recall, fp: s.fp, fn: s.fn }).toEqual({ precision: THRESHOLD, recall: THRESHOLD, fp: 0, fn: 0 });
  });

  it("gives every finding at least one piece of evidence and drops none", () => {
    expect(first.evidence.length).toBeGreaterThan(0);
    expect(first.evidence.filter((e) => e.count === 0)).toEqual([]);
    expect(first.dropped).toEqual([]);
  });

  it("gives the same findings and the same reports when run again", () => {
    const second = runOnce();

    expect(second.geo).toEqual(first.geo);
    expect(second.seo).toEqual(first.seo);
    expect(second.reports).toEqual(first.reports);
  });
});
