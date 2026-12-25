// SEO audit report for one period, Search Console only (ROADMAP P3). English output.
// Every finding cites observation ids; findings that fail the evidence gate are dropped and listed.
import { cannibalisation, CLUSTER_MIN_CLICKS, clusterQueries, PAGE_SHARE } from "../analysis/clusters.js";
import { validateFindings, type Finding } from "../analysis/evidence.js";
import type { AuditResult } from "./geo-audit.js";
import { opportunitySection, type SearchRow } from "./opportunities.js";
import { reconcileSitemapWith, SOURCE_LABEL, type Reconciliation, type SearchSource } from "../analysis/reconcile.js";
import { isAiReferrer } from "../analysis/ai-referrers.js";
import { brandOf, classifyQuery, intentMismatch, isBranded, pageClass } from "../analysis/content.js";
import { comparableUrl } from "../domain.js";
import { expandNodes, jsonLdItems } from "../ingest/geo.js";
import type { Store } from "../db/store.js";

// Project-defined thresholds, not official ranking factors (CLAUDE.md rule 10). Move to docs/SCORING.md when written.
export const ZERO_CLICK_MIN_IMPRESSIONS = 50;
export const STRIKING_MIN_POSITION = 8;
export const STRIKING_MAX_POSITION = 20;
export const STRIKING_MIN_IMPRESSIONS = 100;

const LIST_CAP = 20;

export type ReportInput = {
  siteId: string;
  origin: string;
  periodStart: string;
  periodEnd: string;
  brandTerms?: string[]; // project setting brandTerms; default: the site name from the origin
};

type Cell = { id: string; value: number };
type Entity = Partial<Record<"clicks" | "impressions" | "ctr" | "position", Cell>>;

// A page-and-query row: what one query brought to one page. It is not a page total.
type PageQuery = { id: string; page: string; query: string; impressions: number; clicks: number };

function loadEntities(store: Store, input: ReportInput): { pages: Map<string, Entity>; queries: Map<string, Entity>; pageQueries: PageQuery[]; rowCount: number; lastCollected: string | null } {
  const rows = store.sqlite
    .prepare(
      `SELECT id, entity_type AS entityType, entity_id AS entityId, metric, value, collected_at AS collectedAt,
              json_extract(dimensions_json, '$.query') AS query
       FROM observations WHERE site_id = ? AND source = 'gsc' AND period_start = ? AND period_end = ?`,
    )
    .all(input.siteId, input.periodStart, input.periodEnd) as {
    id: string;
    entityType: string;
    entityId: string;
    metric: "clicks" | "impressions" | "ctr" | "position";
    value: number;
    collectedAt: string;
    query: string | null;
  }[];

  const pages = new Map<string, Entity>();
  const queries = new Map<string, Entity>();
  const pageQueries: PageQuery[] = [];
  const pageQueryClicks = new Map<string, number>();
  let lastCollected: string | null = null;
  for (const row of rows) {
    if (lastCollected === null || row.collectedAt > lastCollected) lastCollected = row.collectedAt;
    if (row.entityType === "page" && row.query !== null) {
      if (row.metric === "impressions") pageQueries.push({ id: row.id, page: row.entityId, query: row.query, impressions: row.value, clicks: 0 });
      if (row.metric === "clicks") pageQueryClicks.set(`${row.entityId}\n${row.query}`, row.value);
      continue;
    }
    const target = row.entityType === "page" ? pages : row.entityType === "query" ? queries : null;
    if (!target) continue;
    const entity = target.get(row.entityId) ?? {};
    entity[row.metric] = { id: row.id, value: row.value };
    target.set(row.entityId, entity);
  }
  for (const row of pageQueries) row.clicks = pageQueryClicks.get(`${row.page}\n${row.query}`) ?? 0;
  return { pages, queries, pageQueries, rowCount: rows.length, lastCollected };
}

type Listed = { key: string; ids: string[] };

function zeroClickPages(pages: Map<string, Entity>): Listed[] {
  const zeroClick: Listed[] = [];
  for (const [url, e] of pages) {
    if (e.impressions && e.clicks && e.impressions.value >= ZERO_CLICK_MIN_IMPRESSIONS && e.clicks.value === 0) {
      zeroClick.push({ key: url, ids: [e.impressions.id, e.clicks.id] });
    }
  }
  return zeroClick;
}

function strikingQueries(queries: Map<string, Entity>): Listed[] {
  const striking: Listed[] = [];
  for (const [q, e] of queries) {
    if (
      e.position && e.impressions &&
      e.position.value >= STRIKING_MIN_POSITION && e.position.value <= STRIKING_MAX_POSITION &&
      e.impressions.value >= STRIKING_MIN_IMPRESSIONS
    ) {
      striking.push({ key: q, ids: [e.position.id, e.impressions.id] });
    }
  }
  return striking;
}

function findingsFrom(zeroClick: Listed[], striking: Listed[]): Finding[] {
  const findings: Finding[] = [];
  if (zeroClick.length > 0) {
    findings.push({
      id: "gsc-zero-click-pages",
      title: `${zeroClick.length} page(s) with at least ${ZERO_CLICK_MIN_IMPRESSIONS} impressions and zero clicks`,
      severity: "medium",
      confidence: "high",
      description: "Pages appear in search results but received no clicks in the period. Project threshold; direct Search Console data.",
      affectedCount: zeroClick.length,
      evidenceIds: zeroClick.flatMap((p) => p.ids),
    });
  }
  if (striking.length > 0) {
    findings.push({
      id: "gsc-striking-distance-queries",
      title: `${striking.length} query(ies) ranking at positions ${STRIKING_MIN_POSITION}-${STRIKING_MAX_POSITION} with ${STRIKING_MIN_IMPRESSIONS}+ impressions`,
      severity: "low",
      confidence: "high",
      description: "Queries close to the first page with meaningful demand. Project threshold; direct Search Console data.",
      affectedCount: striking.length,
      evidenceIds: striking.flatMap((q) => q.ids),
    });
  }
  return findings;
}

const searchRows = (entities: Map<string, Entity>): SearchRow[] =>
  [...entities].flatMap(([key, { clicks, impressions, position }]) =>
    clicks && impressions && position ? [{ key, clicks: clicks.value, impressions: impressions.value, position: position.value, ids: [clicks.id, impressions.id, position.id] }] : [],
  );

// Schema types of each crawled page, from its newest crawl record.
function schemaTypes(store: Store, siteId: string): Map<string, string[]> {
  const rows = store.sqlite
    .prepare("SELECT p.url AS url, r.structured_data_json AS data FROM crawl_results r JOIN pages p ON p.id = r.page_id WHERE p.site_id = ? ORDER BY r.fetched_at")
    .all(siteId) as { url: string; data: string | null }[];
  return new Map(rows.map((r) => [comparableUrl(r.url), expandNodes(jsonLdItems(r.data)).flatMap((i) => i.type?.split(",") ?? [])]));
}

// Query classes come from keyword lists (inferred); a page's class from its schema type or path. Project-defined.
function clusterSection(input: ReportInput, pageQueries: PageQuery[]): { lines: string[]; finding: Finding | null } {
  if (pageQueries.length === 0) return { lines: [], finding: null };
  const brand = input.brandTerms?.length ? input.brandTerms : [brandOf(input.origin)];
  const clusters = clusterQueries(pageQueries.map((r) => ({ query: r.query, impressions: r.impressions })));
  const shared = cannibalisation(pageQueries, brand);
  const lines = [
    "## Query clusters",
    `- Queries with page data grouped by the words they share: ${clusters.length} cluster(s) from ${new Set(pageQueries.map((r) => r.query)).size} queries, ${clusters.filter((c) => c.length > 1).length} with more than one wording.`,
    `- Clusters whose clicks two or more pages share (at least ${CLUSTER_MIN_CLICKS} clicks, ${PAGE_SHARE * 100}% or more each; brand queries left out): ${shared.length}.`,
    ...shared.slice(0, LIST_CAP).map((c) => `- "${c.head}" (${c.queries.length} wording(s), ${c.clicks} clicks): ${c.pages.map((p) => `${p.page} ${p.clicks}`).join("; ")}`),
    "",
  ];
  const ids = shared.flatMap((c) => {
    const queries = new Set(c.queries);
    const pages = new Set(c.pages.map((p) => p.page));
    return pageQueries.filter((r) => queries.has(r.query) && pages.has(comparableUrl(r.page))).map((r) => r.id);
  });
  const finding: Finding | null = shared.length === 0 ? null : {
    id: "gsc-query-cannibalisation",
    title: `${shared.length} query cluster(s) whose clicks several pages share`,
    severity: "low",
    confidence: "low",
    basis: "inferred",
    description: "Two or more pages answer the same question and split its clicks. This can be intended (different languages or products); check each cluster by hand.",
    affectedCount: shared.length,
    evidenceIds: ids.slice(0, 400),
  };
  return { lines, finding };
}

function intentSection(store: Store, input: ReportInput, queries: Map<string, Entity>, pageQueries: PageQuery[]): { lines: string[]; finding: Finding | null; missing: string[] } {
  if (queries.size === 0 && pageQueries.length === 0) return { lines: [], finding: null, missing: [] };
  const brand = input.brandTerms?.length ? input.brandTerms : [brandOf(input.origin)];
  const rows = [...queries].map(([query, e]) => ({ branded: isBranded(query, brand), clicks: e.clicks?.value ?? 0, impressions: e.impressions?.value ?? 0 }));
  const total = (pick: (r: (typeof rows)[number]) => number, only = false) => rows.reduce((n, r) => n + (only && !r.branded ? 0 : pick(r)), 0);
  const share = (pick: (r: (typeof rows)[number]) => number) => (total(pick) === 0 ? "n/a" : `${Math.round((100 * total(pick, true)) / total(pick))}%`);
  const counts = new Map<string, number>();
  for (const q of queries.keys()) {
    const intent = classifyQuery(q, brand) ?? "no class";
    counts.set(intent, (counts.get(intent) ?? 0) + 1);
  }
  const types = schemaTypes(store, input.siteId);
  const byPage = new Map<string, PageQuery[]>();
  for (const row of pageQueries) byPage.set(row.page, [...(byPage.get(row.page) ?? []), row]);
  const found = [...byPage].flatMap(([page, rows]) => {
    const type = pageClass(page, types.get(comparableUrl(page)) ?? []);
    const mismatch = intentMismatch(rows, type, brand);
    return mismatch ? [{ page, type, rows, ...mismatch }] : [];
  });
  const lines = [
    "## Query intent",
    `- Queries by class (keyword lists in knowledge/intent-*.txt, inferred): ${[...counts].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(", ") || "no query rows"}.`,
    ...(rows.length > 0
      ? [`- Branded queries (terms: ${brand.join(", ")}): ${rows.filter((r) => r.branded).length} of ${rows.length}, ${share((r) => r.impressions)} of impressions and ${share((r) => r.clicks)} of clicks in the query rows. Search Console withholds rare queries, so this is not the share of all traffic.`]
      : []),
    ...(pageQueries.length > 0 ? [`- Pages whose queries and page type do not match: ${found.length}.`] : []),
    ...found.slice(0, LIST_CAP).map((f) => `- ${f.page} — mostly ${f.queryClass} queries (${Math.round(f.share * 100)}% of the top impressions), page reads as ${f.type}`),
    "",
  ];
  const finding: Finding | null = found.length === 0 ? null : {
    id: "gsc-intent-mismatch",
    title: `${found.length} page(s) whose queries and page type do not match`,
    severity: "low",
    confidence: "low",
    basis: "inferred",
    description: "Most of the page's top queries are of one intent class and its schema type or path serves another. Keyword lists and page classes are project-defined; check each page by hand.",
    affectedCount: found.length,
    evidenceIds: found.flatMap((f) => f.rows.map((r) => r.id)).slice(0, 400),
  };
  const missing = pageQueries.length > 0 ? [] : ['Query intent: no page-and-query rows for this period, so page and query intent were not compared. Pull Search Console with dimensions ["page", "query"].'];
  return { lines, finding, missing };
}

function list(items: string[]): string {
  const shown = items.slice(0, LIST_CAP).map((u) => `- ${u}`);
  if (items.length > LIST_CAP) shown.push(`- ... and ${items.length - LIST_CAP} more`);
  return shown.length > 0 ? shown.join("\n") : "- none";
}

// Scope line: names only the sources that have data for this site, so the report never says a source is missing when it was ingested.
// The report cannot tell why nothing is stored, so it must not read as "the service returned no data".
const NOT_COLLECTED = "no data collected for this site (not set up, or no result file given)";

function sourceHasRows(store: Store, siteId: string, source: string): boolean {
  return (store.sqlite.prepare("SELECT COUNT(*) AS n FROM observations WHERE site_id = ? AND source = ?").get(siteId, source) as { n: number }).n > 0;
}

// Traffic rows are read per period, so GA4 and Metrica data from another period is missing data for this report.
function hasPeriodRows(store: Store, input: ReportInput, source: "ga4" | "yandex_metrica"): boolean {
  return store.sqlite
    .prepare("SELECT 1 FROM observations WHERE site_id = ? AND source = ? AND period_start = ? AND period_end = ? LIMIT 1")
    .get(input.siteId, source, input.periodStart, input.periodEnd) !== undefined;
}

function scopeSources(store: Store, input: ReportInput, gscAvailable: boolean, sitemapCount: number): string {
  const hasRows = (source: string) =>
    source === "ga4" || source === "yandex_metrica" ? hasPeriodRows(store, input, source) : sourceHasRows(store, input.siteId, source);
  const included = [
    ...(gscAvailable ? ["Google Search Console"] : []),
    ...(sitemapCount > 0 ? ["sitemap"] : []),
    ...(hasRows("ga4") ? ["GA4"] : []),
    ...(hasRows("bing") ? ["Bing Webmaster"] : []),
    ...(hasRows("yandex_webmaster") || hasRows("yandex_metrica") ? ["Yandex"] : []),
  ];
  const notIncluded = [
    ...(hasRows("ga4") ? [] : ["GA4"]),
    ...(hasRows("bing") ? [] : ["Bing"]),
    ...(hasRows("yandex_webmaster") || hasRows("yandex_metrica") ? [] : ["Yandex"]),
  ];
  return `- Sources in this report: ${included.length > 0 ? included.join(", ") : "none"}. Not included: ${notIncluded.join(", ") || "none"}. Crawl and performance results are not part of the search checks.`;
}

export function buildSeoAuditReport(store: Store, input: ReportInput): string {
  return buildSeoAudit(store, input).report;
}

export function buildSeoAudit(store: Store, input: ReportInput): AuditResult {
  const { pages, queries, pageQueries, rowCount, lastCollected } = loadEntities(store, input);
  const gscAvailable = rowCount > 0;
  const sitemap = store.sqlite
    .prepare("SELECT COUNT(*) AS n, MAX(last_seen_at) AS seen FROM pages WHERE site_id = ? AND source = 'sitemap'")
    .get(input.siteId) as { n: number; seen: string | null };

  const traffic = ga4TrafficSection(store, input);
  const intent = intentSection(store, input, queries, pageQueries);
  const clustered = clusterSection(input, pageQueries);
  const zeroClick = zeroClickPages(pages);
  const striking = strikingQueries(queries);
  const brand = input.brandTerms?.length ? input.brandTerms : [brandOf(input.origin)];
  const opportunities = opportunitySection([
    { heading: "Pages", noun: "pages", rows: searchRows(pages), minImpressions: ZERO_CLICK_MIN_IMPRESSIONS, isBrand: () => false, show: (url) => url, also: { heading: "Pages with zero clicks", keys: new Set(zeroClick.map((p) => p.key)) } },
    { heading: "Queries", noun: "queries", rows: searchRows(queries), minImpressions: STRIKING_MIN_IMPRESSIONS, isBrand: (q) => isBranded(q, brand), show: (q) => `"${q}"`, also: { heading: `Queries at positions ${STRIKING_MIN_POSITION}-${STRIKING_MAX_POSITION}`, keys: new Set(striking.map((q) => q.key)) } },
  ]);
  const candidates = [...findingsFrom(zeroClick, striking), ...(opportunities.finding ? [opportunities.finding] : []), ...(intent.finding ? [intent.finding] : []), ...(clustered.finding ? [clustered.finding] : []), ...(traffic.aiFinding ? [traffic.aiFinding] : [])];
  const { valid, problems } = validateFindings(store, input.siteId, candidates);
  const recons: Reconciliation[] = (["gsc", "bing", "yandex"] as SearchSource[]).map((src) => reconcileSitemapWith(store, input.siteId, src, input.periodStart, input.periodEnd));
  const recon = recons[0]!;

  const missing: string[] = [...intent.missing];
  if (!gscAvailable) missing.push("Search Console: no rows for this period. No findings from Search Console are reported.");
  if (sitemap.n === 0) missing.push("Sitemap: no URLs ingested. Run /sitemap-sync first.");
  const cap = store.sqlite.prepare("SELECT url_cap AS cap FROM sites WHERE id = ?").get(input.siteId) as { cap: number } | undefined;
  if (sitemap.n > 0 && cap && sitemap.n === cap.cap) {
    missing.push(`Sitemap: ${sitemap.n} URLs equals the URL cap (${cap.cap}). The sitemap may be truncated, so reconciliation is partial.`);
  }
  // Bing and Yandex: no rows at all, or rows without page-level data (the reconciliation needs pages).
  for (const [src, table, label] of [["bing", "bing", "Bing Webmaster"], ["yandex", "yandex_webmaster", "Yandex Webmaster"]] as const) {
    if (!sourceHasRows(store, input.siteId, table)) missing.push(`${label}: ${NOT_COLLECTED}. ${label.split(" ")[0]} is not part of the reconciliation.`);
    else if (recons.find((r) => r.source === src)?.sourcePageCount === 0) missing.push(`${label}: no page-level data for this period. Reconciliation with the sitemap is not possible.`);
  }
  if (gscAvailable && recon.sourcePageCount === 0) missing.push("Search Console: no page-level rows. Reconciliation is not possible.");
  for (const [table, label] of [["ga4", "GA4"], ["yandex_metrica", "Yandex Metrica"]] as const) {
    if (!hasPeriodRows(store, input, table)) {
      missing.push(`${label}: ${sourceHasRows(store, input.siteId, table) ? "no data for this period" : NOT_COLLECTED}. Its traffic is not part of this report.`);
    }
  }

  const sections: string[] = [
    `# SEO audit: ${input.origin}`,
    "",
    "## Scope",
    `- Site: ${input.origin}`,
    `- Period: ${input.periodStart} to ${input.periodEnd}`,
    scopeSources(store, input, gscAvailable, sitemap.n),
    "",
    "## Data sources and date ranges",
    gscAvailable
      ? `- Search Console: ${rowCount} observations for ${input.periodStart} to ${input.periodEnd}. Freshness: delayed. Last collected: ${lastCollected}.`
      : "- Search Console: not available for this period.",
    sitemap.n > 0
      ? `- Sitemap: ${sitemap.n} URL(s), last seen ${sitemap.seen}.`
      : "- Sitemap: not available.",
    "",
    "## Missing data",
    ...(missing.length > 0 ? missing.map((m) => `- ${m}`) : ["- none"]),
    "",
    "## Findings",
  ];

  if (valid.length === 0) {
    sections.push(gscAvailable ? "No findings met the project thresholds." : "No findings: Search Console data is not available.");
  }
  for (const f of valid) {
    sections.push(
      `### ${f.title}`,
      `- Severity: ${f.severity}. Confidence: ${f.confidence}. Affected: ${f.affectedCount}.`,
      `- ${f.description}`,
      `- Evidence: ${f.evidenceIds.length} observation(s), first: ${f.evidenceIds.slice(0, 3).join(", ")}.`,
      "",
    );
  }

  sections.push(
    ...opportunities.lines, ...intent.lines, ...clustered.lines,
    ...traffic.lines,
    "",
    "## Sitemap and search reconciliation",
    ...recons.flatMap((r) => {
      const label = SOURCE_LABEL[r.source];
      if (r.sourcePageCount === 0) return [`Not available: ${label} page data is missing for this period.`, ""];
      const when = r.snapshot ? ` (snapshot collected ${r.collectedOn})` : "";
      return [
        `### ${label}${when}`,
        `- Sitemap URLs: ${r.sitemapCount}. ${label} pages: ${r.sourcePageCount}. In both: ${r.both}.`,
        "",
        `In sitemap, no ${label} page data for this period (${r.sitemapOnly.length}):`,
        list(r.sitemapOnly),
        "",
        `In ${label}, not in sitemap (${r.sourceOnly.length}):`,
        list(r.sourceOnly),
        "",
      ];
    }),
    "## Evidence check",
    `- Candidate findings: ${candidates.length}. Kept: ${valid.length}. Dropped: ${candidates.length - valid.length}.`,
    ...problems.map((p) => `- Dropped: ${p}`),
    "",
    "## Limitations",
    "- Thresholds are project-defined. They are not Google ranking factors.",
    "- Search Console data is delayed and sampled for large sites. Totals may not match the Search Console UI.",
    "- Only one period is analyzed. No trend claims.",
    "",
  );
  return { report: sections.join("\n"), findings: valid, dropped: problems };
}

// GA4 traffic for the period: total sessions by source and AI referral sessions. Measured.
export function ga4TrafficSection(store: Store, input: ReportInput): { lines: string[]; aiFinding: Finding | null } {
  const rows = store.sqlite
    .prepare(
      `SELECT id, value, json_extract(dimensions_json, '$.sessionSource') AS source FROM observations
       WHERE site_id = ? AND source = 'ga4' AND metric = 'sessions' AND period_start = ? AND period_end = ?
         AND json_extract(dimensions_json, '$.sessionSource') IS NOT NULL`,
    )
    .all(input.siteId, input.periodStart, input.periodEnd) as { id: string; value: number; source: string }[];
  const metrica = metricaLines(store, input);
  const bing = bingTrafficLines(store, input);
  if (rows.length === 0) {
    return { lines: ["## Traffic", "Not available: no GA4 session-source data for this period.", ...metrica, ...bing], aiFinding: null };
  }
  const total = rows.reduce((sum, r) => sum + r.value, 0);
  const ai = rows.filter((r) => isAiReferrer(r.source));
  const aiTotal = ai.reduce((sum, r) => sum + r.value, 0);
  const lines = [
    "## Traffic",
    `- GA4 sessions in ${rows.length} source group(s) for ${input.periodStart} to ${input.periodEnd}: ${total}.`,
    `- GA4 AI referral sessions: ${aiTotal} from ${ai.length} source(s): ${ai.map((r) => `${r.source} (${r.value})`).join(", ") || "none"}.`,
  ];
  lines.push(...metrica, ...bing);
  const aiFinding: Finding | null =
    ai.length > 0
      ? {
          id: "ga4-ai-referral-sessions",
          title: `${aiTotal} AI referral session(s) in the period`,
          severity: "info",
          confidence: "high",
          description: `Sessions whose source is an AI assistant host (knowledge/ai-referrers.md). Direct GA4 data for ${input.periodStart} to ${input.periodEnd}; the host list is project-defined.`,
          affectedCount: ai.length,
          evidenceIds: ai.map((r) => r.id),
          basis: "measured",
        }
      : null;
  return { lines, aiFinding };
}

// Yandex Metrica traffic sources for the period (measured). Empty when nothing was ingested.
function metricaLines(store: Store, input: ReportInput): string[] {
  const rows = store.sqlite
    .prepare(
      `SELECT json_extract(dimensions_json, '$.ym:s:trafficSource') AS source, value FROM observations
       WHERE site_id = ? AND source = 'yandex_metrica' AND metric = 'ym:s:visits' AND period_start = ? AND period_end = ?`,
    )
    .all(input.siteId, input.periodStart, input.periodEnd) as { source: string | null; value: number }[];
  if (rows.length === 0) return [];
  const total = rows.reduce((sum, r) => sum + r.value, 0);
  return [
    `- Yandex Metrica: ${total} visits in ${rows.length} traffic source(s) for ${input.periodStart} to ${input.periodEnd}: ${rows
      .map((r) => `${r.source ?? "unknown"} (${r.value})`)
      .join(", ")}.`,
  ];
}

// Bing daily impressions and clicks for the period (site-level rows from bing_search_stats). Measured.
function bingTrafficLines(store: Store, input: ReportInput): string[] {
  const row = store.sqlite
    .prepare(
      // Each collection stores its own rows for the same day: take the latest value per day, then add up the days.
      `SELECT
         COALESCE(SUM(CASE WHEN metric = 'impressions' THEN value END), 0) AS impressions,
         COALESCE(SUM(CASE WHEN metric = 'clicks' THEN value END), 0) AS clicks,
         COUNT(DISTINCT day) AS days
       FROM (
         SELECT metric, value, json_extract(dimensions_json, '$.date') AS day,
                ROW_NUMBER() OVER (PARTITION BY metric, json_extract(dimensions_json, '$.date') ORDER BY collected_at DESC) AS newest
         FROM observations
         WHERE site_id = ? AND source = 'bing' AND entity_type = 'site'
           AND json_extract(dimensions_json, '$.date') BETWEEN ? AND ?
       )
       WHERE newest = 1`,
    )
    .get(input.siteId, input.periodStart, input.periodEnd) as { impressions: number; clicks: number; days: number };
  if (row.days === 0) return [];
  return [`- Bing Webmaster: ${row.impressions} impressions and ${row.clicks} clicks over ${row.days} day(s) in ${input.periodStart} to ${input.periodEnd}.`];
}
