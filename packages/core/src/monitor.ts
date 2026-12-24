// Monitoring (Phase 4): compare what this run saw with the last known values and report what got worse.
// One rule everywhere: a value that was not observed is not a change. It keeps its last known value.
// The thresholds are project-defined, not ranking factors. They can be set in awesome-seo.json (`monitor`).
import type { Store } from "./db/store.js";
import { isNoindexRow } from "./indexability.js";
import { normalizeUrl } from "./domain.js";

export type Thresholds = { gscMinImpressions: number; gscDropPercent: number; cruxRisePercent: number };
export const DEFAULT_THRESHOLDS: Thresholds = { gscMinImpressions: 20, gscDropPercent: 80, cruxRisePercent: 20 };

// Good and poor limits of the Core Web Vitals, p75. VERIFY: values as published on web.dev/articles/vitals.
const CRUX_LIMITS: Record<string, [good: number, poor: number]> = {
  field_lcp_p75_ms: [2500, 4000],
  field_inp_p75_ms: [200, 500],
  field_cls_p75: [0.1, 0.25],
};
const UNFINISHED = ["RATE_LIMITED", "NOT_REQUESTED"];
const DAY_MS = 86_400_000;

// canonical: null means the page has none; undefined means it was not observed.
type PageState = { runId: string; status: number; noindex: boolean | null; canonical?: string | null };
export type GscPages = { start: string; end: string; impressions: Record<string, number>; complete: boolean };
export type Observed = {
  pages: Record<string, PageState>;
  sitemap: string[] | null;
  gsc: GscPages | null;
  crux: Record<string, Record<string, number>>;
};
export type MonitorState = Observed & { version: 1; origin: string; updatedAt: string };
export type Alert = { kind: "noindex" | "status" | "canonical" | "sitemap" | "impressions" | "crux"; target: string; detail: string };
export type MonitorResult = { first: boolean; alerts: Alert[]; notChecked: string[]; state: MonitorState };

const jsonLines = (text: string): Record<string, unknown>[] =>
  text.split("\n").flatMap((raw) => {
    if (!raw.trim()) return [];
    try {
      return [JSON.parse(raw) as Record<string, unknown>];
    } catch {
      return [];
    }
  });

// Null when the list cannot show that a URL left the sitemap: empty, or cut short by a cap or a failed child sitemap.
export function readSitemapList(text: string): string[] | null {
  const rows = jsonLines(text);
  if (rows.length === 0 || rows.some((r) => r.partial === true)) return null;
  return rows.flatMap((r) => (typeof r.url === "string" ? [normalizeUrl(r.url)] : []));
}

export function readGscPages(text: string): GscPages | null {
  const out: GscPages = { start: "", end: "", impressions: {}, complete: true };
  for (const r of jsonLines(text) as { period_start?: string; period_end?: string; dimensions?: { page?: string }; impressions?: number; truncated?: boolean }[]) {
    const page = r.dimensions?.page;
    if (!page || !/^https?:\/\//.test(page) || typeof r.impressions !== "number" || !r.period_start || !r.period_end) continue;
    out.start = r.period_start;
    out.end = r.period_end;
    const url = normalizeUrl(page);
    out.impressions[url] = (out.impressions[url] ?? 0) + r.impressions;
    if (r.truncated) out.complete = false;
  }
  return out.end ? out : null;
}

export function readCrux(texts: string[]): Observed["crux"] {
  const out: Observed["crux"] = {};
  for (const text of texts) {
    const data = (JSON.parse(text) as { data?: { target?: { url?: string; origin?: string }; formFactor?: string; field?: Record<string, unknown> } | null }).data;
    const target = data?.target?.url ?? data?.target?.origin;
    const values = Object.fromEntries(Object.entries(data?.field ?? {}).filter(([name, v]) => name in CRUX_LIMITS && typeof v === "number")) as Record<string, number>;
    if (target && Object.keys(values).length > 0) out[`${target}|${data?.formFactor ?? "all"}`] = values;
  }
  return out;
}

export function readCrawlPages(store: Store, siteId: string, runIds: string[]): Observed["pages"] {
  const rows = store.sqlite
    .prepare(
      `SELECT p.url AS url, r.run_id AS runId, r.status AS status, r.canonical AS canonical, r.signals_json AS signals, r.redirect_chain_json AS chain, r.errors_json AS errors
       FROM crawl_results r JOIN pages p ON p.id = r.page_id WHERE p.site_id = ? AND r.run_id IN (SELECT value FROM json_each(?)) ORDER BY r.fetched_at`,
    )
    .all(siteId, JSON.stringify(runIds)) as { url: string; runId: string; status: number | null; canonical: string | null; signals: string | null; chain: string | null; errors: string | null }[];
  const out: Observed["pages"] = {};
  for (const r of rows) {
    const errors = (JSON.parse(r.errors ?? "[]") as { code: string }[]).map((e) => e.code);
    const first = (JSON.parse(r.chain ?? "[]") as { status: number }[])[0];
    const status = first?.status ?? r.status;
    if (status === null || errors.some((c) => UNFINISHED.includes(c))) continue;
    // noindex and canonical belong to the page itself: read them only when this URL answered with its own HTML.
    const read = !first && status === 200 && r.signals !== null;
    out[r.url] = { runId: r.runId, status, noindex: read ? isNoindexRow(r.signals) : null, ...(read ? { canonical: r.canonical } : {}) };
  }
  return out;
}

const periodDays = (g: GscPages) => (Date.parse(g.end) - Date.parse(g.start)) / DAY_MS;
const rating = (name: string, v: number) => (v <= (CRUX_LIMITS[name]?.[0] ?? 0) ? 0 : v <= (CRUX_LIMITS[name]?.[1] ?? 0) ? 1 : 2);

export function monitor(origin: string, previous: MonitorState | null, now: Observed, limits: Thresholds, at: string): MonitorResult {
  const before: Observed = previous ?? { pages: {}, sitemap: null, gsc: null, crux: {} };
  const alerts: Alert[] = [];
  const notChecked: string[] = [];
  const alert = (kind: Alert["kind"], target: string, detail: string) => alerts.push({ kind, target, detail });

  const pages = { ...before.pages };
  const seen = Object.entries(now.pages).sort(([a], [b]) => a.localeCompare(b));
  if (seen.length === 0) notChecked.push("Crawl: no fetched page was given, so status, noindex and canonical were not checked.");
  else if (previous && seen.every(([url, p]) => pages[url]?.runId === p.runId)) notChecked.push("Crawl: this run is already in the baseline. Crawl again to see changes.");
  for (const [url, page] of seen) {
    const old = pages[url];
    if (old) {
      const runs = `(run ${old.runId} → ${page.runId})`;
      if (old.status !== page.status) alert("status", url, `${old.status} → ${page.status} ${runs}`);
      if (old.noindex === false && page.noindex === true) alert("noindex", url, `noindex added ${runs}`);
      if (old.canonical !== undefined && page.canonical !== undefined && old.canonical !== page.canonical) {
        alert("canonical", url, `${old.canonical ?? "none"} → ${page.canonical ?? "none"} ${runs}`);
      }
    }
    pages[url] = { ...old, ...page, noindex: page.noindex ?? old?.noindex ?? null };
  }

  let sitemap = before.sitemap;
  if (now.sitemap === null) notChecked.push("Sitemap: no complete list was given (missing, empty, capped or a child sitemap failed).");
  else {
    const listed = new Set(now.sitemap);
    for (const url of before.sitemap ?? []) if (!listed.has(url)) alert("sitemap", url, "no longer listed in the sitemap");
    sitemap = now.sitemap;
  }

  let gsc = before.gsc;
  if (now.gsc === null) notChecked.push("Search Console: no page data was given.");
  else if (!gsc) gsc = now.gsc;
  else if (now.gsc.end <= gsc.end) notChecked.push(`Search Console: the data is not newer than the baseline (ends ${gsc.end}).`);
  else if (periodDays(now.gsc) !== periodDays(gsc)) {
    notChecked.push("Search Console: the period has another length than the baseline, so it was not compared. It is the new baseline.");
    gsc = now.gsc;
  } else {
    const period = `${gsc.start}..${gsc.end} → ${now.gsc.start}..${now.gsc.end}`;
    for (const [url, had] of Object.entries(gsc.impressions).sort(([, a], [, b]) => b - a)) {
      const has = now.gsc.impressions[url] ?? (now.gsc.complete ? 0 : undefined);
      if (has === undefined || had < limits.gscMinImpressions) continue;
      if ((100 * (had - has)) / had >= limits.gscDropPercent) alert("impressions", url, `${had} → ${has} impressions (${period})`);
    }
    if (!now.gsc.complete) notChecked.push("Search Console: the page list was truncated, so pages missing from it were not judged.");
    gsc = now.gsc;
  }

  const crux = { ...before.crux };
  if (Object.keys(now.crux).length === 0) notChecked.push("CrUX: no field data was given (no result, or too little traffic).");
  for (const [target, values] of Object.entries(now.crux)) {
    for (const [name, value] of Object.entries(values)) {
      const old = crux[target]?.[name];
      if (old === undefined) continue;
      const worse = rating(name, value) > rating(name, old) || (rating(name, value) > 0 && value >= old * (1 + limits.cruxRisePercent / 100) && value > old);
      if (worse) alert("crux", target, `${name} ${old} → ${value}`);
    }
    crux[target] = { ...crux[target], ...values };
  }

  const state: MonitorState = { version: 1, origin, updatedAt: at, pages, sitemap, gsc, crux };
  return { first: previous === null, alerts: previous === null ? [] : alerts, notChecked, state };
}

const TITLES: Record<Alert["kind"], string> = {
  noindex: "New noindex",
  status: "Status changes",
  canonical: "Canonical changes",
  sitemap: "Dropped from the sitemap",
  impressions: "Lost Search Console impressions",
  crux: "CrUX field regressions",
};
const LIST_CAP = 100;

export function renderAlerts(origin: string, at: string, result: Pick<MonitorResult, "first" | "alerts" | "notChecked">): string {
  const sections = (Object.keys(TITLES) as Alert["kind"][]).flatMap((kind) => {
    const items = result.alerts.filter((a) => a.kind === kind);
    if (items.length === 0) return [];
    const shown = items.slice(0, LIST_CAP).map((a) => `- ${a.target} — ${a.detail}`);
    if (items.length > LIST_CAP) shown.push(`- ... and ${items.length - LIST_CAP} more`);
    return [`## ${TITLES[kind]} (${items.length})`, ...shown, ""];
  });
  const summary = result.first ? "Baseline recorded. The next run compares with it." : result.alerts.length === 0 ? "No alert." : `${result.alerts.length} alert(s).`;
  return [
    `# Monitor: ${origin}`,
    "",
    `- Checked: ${at}. Thresholds are project-defined, not ranking factors.`,
    `- ${summary}`,
    "",
    ...sections,
    ...(result.notChecked.length > 0 ? ["## Not checked", ...result.notChecked.map((n) => `- ${n}`), ""] : []),
  ].join("\n");
}
