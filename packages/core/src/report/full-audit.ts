// One report for the whole site: the technical audit, the GEO / AIO / AEO audit and the SEO audit, with a single
// ranked "Needs attention" list and a single "Missing data" list. Nothing is added to the evidence: every item is
// a finding of one of the three reports (with its evidence) or a counted fact from the technical audit. Severities
// and confidence are the ones those reports already give.
import type { Finding } from "../analysis/evidence.js";
import type { Store } from "../db/store.js";
import { buildCrawlDiff } from "./diff.js";
import { merchantSection, performanceSection } from "./external-sections.js";
import { buildGeoAudit } from "./geo-audit.js";
import { buildSeoAudit } from "./seo-audit.js";
import { buildTechnicalAudit } from "./technical-audit.js";
import { actionItems, actionPlan, technicalScore } from "../scoring.js";
import { AUDIT_SCHEMA_VERSION, type AuditData } from "./audit-data.js";

const MAX_LISTED = 25;
const RANK = { high: 0, medium: 1, low: 2, info: 3 } as const;

export type AttentionItem = { severity: keyof typeof RANK; source: "technical" | "geo" | "seo"; text: string; affected: number };

export type FullAuditInput = {
  siteId: string;
  origin: string;
  runId: string;
  extraRunIds?: string[];
  mode: "quick" | "deep";
  periodStart?: string;
  periodEnd?: string;
  searchPages?: string[];
  thinWords?: number; // project setting thinContentWords
  brandTerms?: string[]; // project setting brandTerms
  performance?: string[]; // saved performance tool results (JSON text)
  merchant?: string; // saved google_merchant_list_product_issues result (JSON text)
  diffFrom?: string; // earlier crawl run to compare with
  generatedAt?: string; // ISO UTC time written to the audit data; default now
};

// The lines of a report's "## Missing data" section.
function missingLines(report: string): string[] {
  const start = report.indexOf("## Missing data");
  if (start === -1) return [];
  const next = report.indexOf("\n## ", start + 1);
  return report
    .slice(start, next === -1 ? undefined : next)
    .split("\n")
    .filter((l) => l.startsWith("- "))
    .map((l) => l.slice(2));
}

// The scope and counts of the change report; the full lists stay in `awesome-seo diff`.
function changeSection(store: Store, input: FullAuditInput): { lines: string[]; missing: string[] } {
  if (!input.diffFrom) return { lines: [], missing: ["Changes: no earlier run given (--diff-from), so nothing is compared."] };
  const diff = buildCrawlDiff(store, { siteId: input.siteId, origin: input.origin, fromRunId: input.diffFrom, toRunId: input.runId });
  const wanted = diff.slice(diff.indexOf("## Scope"), diff.indexOf("## Status changes")).split("\n").filter((l) => l.startsWith("- "));
  return { lines: ["## Change since an earlier run", ...wanted, "- Full lists: `awesome-seo diff`.", ""], missing: [] };
}

const fromFinding = (source: "geo" | "seo", f: Finding): AttentionItem => ({
  severity: f.severity,
  source,
  affected: f.affectedCount,
  text: `${f.title} (${source}; confidence ${f.confidence}${f.basis ? `, ${f.basis}` : ""}; ${f.evidenceIds.length} observation(s) as evidence)`,
});

// Page URLs (entity_type page) and the origin (entity_type site) behind a finding's evidence, sorted for stable output.
function urlsFor(store: Store, siteId: string, origin: string, evidenceIds: string[]): string[] {
  if (evidenceIds.length === 0) return [];
  const marks = evidenceIds.map(() => "?").join(",");
  const rows = store.sqlite
    .prepare(`SELECT DISTINCT entity_type AS type, entity_id AS id FROM observations WHERE site_id = ? AND id IN (${marks})`)
    .all(siteId, ...evidenceIds) as { type: string; id: string }[];
  const urls = rows.map((r) => (r.type === "page" ? r.id : origin));
  return [...new Set(urls)].sort();
}

const findingData = (store: Store, input: FullAuditInput, f: Finding) => ({
  id: f.id, title: f.title, severity: f.severity, confidence: f.confidence, basis: f.basis ?? null, affectedCount: f.affectedCount, evidenceIds: f.evidenceIds,
  urls: urlsFor(store, input.siteId, input.origin, f.evidenceIds),
});

export function buildFullAudit(store: Store, input: FullAuditInput): { report: string; attention: AttentionItem[]; data: AuditData } {
  const technical = buildTechnicalAudit(store, { siteId: input.siteId, origin: input.origin, runId: input.runId, extraRunIds: input.extraRunIds, searchPages: input.searchPages, thinWords: input.thinWords });
  const geo = buildGeoAudit(store, { siteId: input.siteId, origin: input.origin, runId: input.runId });
  const hasPeriod = Boolean(input.periodStart && input.periodEnd);
  const seo = hasPeriod
    ? buildSeoAudit(store, { siteId: input.siteId, origin: input.origin, periodStart: input.periodStart as string, periodEnd: input.periodEnd as string, brandTerms: input.brandTerms })
    : null;

  const attention: AttentionItem[] = [
    ...technical.facts.map((f) => ({ severity: f.severity, source: "technical" as const, affected: f.count, text: `${f.count} ${f.title} (technical; counted from crawl rows)` })),
    ...geo.findings.map((f) => fromFinding("geo", f)),
    ...(seo ? seo.findings.map((f) => fromFinding("seo", f)) : []),
  ].sort((a, b) => RANK[a.severity] - RANK[b.severity] || b.affected - a.affected || a.text.localeCompare(b.text));

  const missing = new Map<string, string>();
  const missingData: AuditData["missing"] = [];
  const add = (source: string, line: string) => {
    if (missing.has(line)) return;
    missing.set(line, `- (${source}) ${line}`);
    missingData.push({ source, text: line });
  };
  for (const l of missingLines(technical.report)) add("technical", l);
  for (const l of missingLines(geo.report)) add("geo", l);
  if (input.extraRunIds?.length) add("geo", `GEO, AIO and AEO checks cover the main crawl run only; ${input.extraRunIds.length} follow-up run(s) are not included.`);
  if (seo) for (const l of missingLines(seo.report)) add("seo", l);
  else add("seo", "Search Console, GA4, Bing and Yandex: no period given, so the search part was not built. Turn them on from docs/CREDENTIALS.md (GOOGLE_SERVICE_ACCOUNT_KEY_FILE, the GA4 property, BING_WEBMASTER_API_KEY, and the Yandex token) and pass a start and end date.");

  const extra = { performance: performanceSection(input.performance ?? []), merchant: merchantSection(input.merchant), changes: changeSection(store, input) };
  for (const [source, section] of Object.entries(extra)) for (const line of section.missing) add(source, line);

  const runs = [input.runId, ...(input.extraRunIds ?? [])];
  const listed = attention.slice(0, MAX_LISTED).map((a) => `- [${a.severity}] ${a.text}`);
  if (attention.length > MAX_LISTED) listed.push(`- ... and ${attention.length - MAX_LISTED} more`);

  const { score, withheld, partialScope } = technicalScore(technical.facts, technical.basis);
  const plan = actionPlan(technical.facts, technical.basis.pages);

  const head = [
    `# Site audit: ${input.origin}`,
    "",
    "## Scope",
    `- Mode: ${input.mode}.${input.mode === "quick" ? " The results describe a sample of the site, not all of it." : ""}`,
    `- Crawl run${runs.length > 1 ? "s" : ""}: ${runs.join(", ")}`,
    hasPeriod ? `- Search period: ${input.periodStart} to ${input.periodEnd}.` : "- Search period: none.",
    "- Severities are project-defined and are not Google, Bing, Yandex or AI platform ranking factors. Each item comes from one of the three reports below.",
    "",
    "## Technical score",
    score === null
      ? `- Not scored: ${withheld}.`
      : `- ${score} of 100${partialScope ? ` for the checked pages only (${partialScope})` : input.mode === "quick" ? " for the sampled pages" : ""}. Project-defined (docs/SCORING.md), from crawl checks only; not a ranking factor.`,
    "",
    "## Action plan (technical)",
    ...(plan.length > 0 ? plan : ["- No technical item above information level."]),
    "",
    "## Needs attention",
    ...(listed.length > 0 ? listed : ["- Nothing met a threshold."]),
    "",
    "## Missing data",
    ...(missing.size > 0 ? [...missing.values()] : ["- none"]),
    "",
    ...extra.performance.lines,
    ...extra.merchant.lines,
    ...extra.changes.lines,
    "---",
    "",
  ];
  const data: AuditData = {
    schemaVersion: AUDIT_SCHEMA_VERSION,
    meta: {
      origin: input.origin,
      runIds: runs,
      period: hasPeriod ? { start: input.periodStart as string, end: input.periodEnd as string } : null,
      mode: input.mode,
      generatedAt: input.generatedAt ?? new Date().toISOString(),
    },
    technical: { score, withheld, partialScope, facts: technical.facts },
    findings: [
      ...geo.findings.map((f) => ({ source: "geo" as const, ...findingData(store, input, f) })),
      ...(seo ? seo.findings.map((f) => ({ source: "seo" as const, ...findingData(store, input, f) })) : []),
    ],
    attention: attention.map((a) => ({ severity: a.severity, source: a.source, text: a.text, affected: a.affected })),
    actionPlan: actionItems(technical.facts, technical.basis.pages).map(({ title: _title, ...item }) => item),
    missing: missingData,
  };
  return { data, report: [...head, technical.report, "---", "", geo.report, ...(seo ? ["---", "", seo.report] : [])].join("\n"), attention };
}
