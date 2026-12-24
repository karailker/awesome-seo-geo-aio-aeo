// P6 report: GEO (citation readiness), AIO (machine-readable content and AI crawler access),
// AEO (structured data validation, answer coverage). Measured facts and inferred findings are
// labeled. Every finding cites observation ids; findings that fail the evidence gate are dropped.
import { HARD_BELOW, READABLE_MIN_WORDS } from "../analysis/content.js";
import { validateFindings, type Finding } from "../analysis/evidence.js";
import type { Store } from "../db/store.js";
import { entityConflicts } from "../analysis/entity.js";
import { isIncomplete, isShortAnswer, SHORT_ANSWER_WORDS } from "../analysis/faq.js";
import { runEntityPages, runFaqPages } from "../ingest/geo.js";

// Project-defined thresholds (not Google ranking factors; see docs/SCORING.md when written).
export const THIN_CONTENT_WORDS = 300;
const LIST_CAP = 20;

type Obs = { id: string; entityId: string; metric: string; value: number; dims: string | null };

export type GeoReportInput = { siteId: string; origin: string; runId: string };

function pageObs(store: Store, siteId: string, runId: string): Obs[] {
  return store.sqlite
    .prepare(
      `SELECT id, entity_id AS entityId, metric, value, dimensions_json AS dims FROM observations
       WHERE site_id = ? AND source = 'crawl' AND entity_type = 'page' AND json_extract(dimensions_json, '$.run_id') = ?`,
    )
    .all(siteId, runId) as Obs[];
}

function siteObs(store: Store, siteId: string): Obs[] {
  return store.sqlite
    .prepare(
      `SELECT id, entity_id AS entityId, metric, value, dimensions_json AS dims FROM observations
       WHERE site_id = ? AND source = 'crawl' AND entity_type = 'site'`,
    )
    .all(siteId) as Obs[];
}

const pick = (rows: Obs[], metric: string, pred: (v: number) => boolean) =>
  rows.filter((r) => r.metric === metric && pred(r.value));

const list = (items: string[]) => {
  const shown = items.slice(0, LIST_CAP).map((u) => `- ${u}`);
  if (items.length > LIST_CAP) shown.push(`- ... and ${items.length - LIST_CAP} more`);
  return shown.length > 0 ? shown.join("\n") : "- none";
};

function finding(
  id: string,
  title: string,
  severity: Finding["severity"],
  description: string,
  rows: Obs[],
  basis: "measured" | "inferred",
  confidence: Finding["confidence"] = "high",
): Finding {
  return {
    id,
    title,
    severity,
    confidence,
    description,
    affectedCount: new Set(rows.map((r) => r.entityId)).size,
    evidenceIds: rows.map((r) => r.id).slice(0, 400),
    basis,
  };
}

type Readiness = {
  contentSignals: string[] | null; llmsFullTxt: boolean | null; markdownNegotiated: boolean | null; markdownLink: string | null;
  homeRead: boolean; wellKnown: Record<string, boolean | null>; notFoundStatus?: number | null;
};

// Facts only: these conventions are young, so their absence is not reported as a finding.
function readinessLines(row: Obs | undefined): string[] {
  if (!row) return ["- not checked."];
  const d = JSON.parse(row.dims ?? "{}") as Readiness;
  const found = (value: boolean | null) => (value === null ? "not checked" : value ? "found" : "not found");
  const paths = (want: boolean | null) => Object.entries(d.wellKnown).filter(([, v]) => v === want).map(([p]) => p);
  const unchecked = paths(null);
  return [
    "- These are young or proposed conventions. None is required and none is a ranking factor.",
    `- A URL that does not exist answers with status ${d.notFoundStatus ?? "not checked"}.`,
    `- Content-Signal lines in robots.txt: ${d.contentSignals === null ? "not checked" : d.contentSignals.join("; ") || "none"}.`,
    `- llms-full.txt: ${found(d.llmsFullTxt)}.`,
    `- Markdown on request (Accept: text/markdown): ${d.markdownNegotiated === null ? "not checked" : d.markdownNegotiated ? "served" : "not served"}.`,
    `- Markdown alternate linked from the home page: ${d.markdownLink ?? (d.homeRead ? "none" : "not checked")}.`,
    `- /.well-known files found: ${paths(true).join(", ") || "none"}.${unchecked.length > 0 ? ` Not checked: ${unchecked.join(", ")}.` : ""}`,
  ];
}

const quote = (text: string) => `"${text.length > 100 ? `${text.slice(0, 100)}...` : text}"`;

// What the FAQPage markup holds, then the questions to look at.
function faqLines({ pages, shared }: ReturnType<typeof runFaqPages>): string[] {
  if (pages.length === 0) return ["- FAQ questions: none to judge, no page has FAQPage markup in JSON-LD."];
  const all = pages.flatMap((p) => p.questions.map((q) => ({ url: p.url, ...q })));
  const incomplete = all.filter(isIncomplete);
  const short = all.filter((q) => isShortAnswer(q.answer));
  const problems = [
    ...incomplete.map((q) => `${q.url}: ${q.question ? `${quote(q.question)} has no answer text` : "a question has no text"}`),
    ...shared.map((s) => `${quote(s.question)} is on ${s.urls.length} pages with ${s.answersDiffer ? "different answers" : "the same answer"}, e.g. ${s.urls.slice(0, 3).join(", ")}`),
    ...short.map((q) => `${q.url}: the answer to ${quote(q.question)} is ${quote(q.answer)}`),
  ];
  return [
    `- Questions read from that markup: ${all.length}. Without question or answer text: ${incomplete.length}. With an answer under ${SHORT_ANSWER_WORDS} words: ${short.length}. Marked up on two or more pages: ${shared.length}.`,
    ...(problems.length > 0 ? [list(problems)] : []),
  ];
}

// The report text and the findings it kept (and the reasons for the ones the evidence gate dropped).
export type AuditResult = { report: string; findings: Finding[]; dropped: string[] };

export function buildGeoReport(store: Store, input: GeoReportInput): string {
  return buildGeoAudit(store, input).report;
}

export function buildGeoAudit(store: Store, input: GeoReportInput): AuditResult {
  const pages = pageObs(store, input.siteId, input.runId);
  const sites = siteObs(store, input.siteId);
  const pageCount = new Set(pages.map((p) => p.entityId)).size;
  const runRow = store.sqlite
    .prepare("SELECT url_count AS n, status AS status, started_at AS started FROM crawl_runs WHERE id = ?")
    .get(input.runId) as { n: number; status: string; started: string } | undefined;

  const sitemapCount = (store.sqlite
    .prepare("SELECT COUNT(*) AS n FROM pages WHERE site_id = ? AND source = 'sitemap'")
    .get(input.siteId) as { n: number }).n;
  const urlCap = (store.sqlite.prepare("SELECT url_cap AS cap FROM sites WHERE id = ?").get(input.siteId) as { cap: number } | undefined)?.cap ?? 0;
  const partialCrawl = runRow !== undefined && sitemapCount > runRow.n;

  // Every ingested access result is stored. Only the most recently ingested one is reported, so a second run
  // does not list each AI crawler twice.
  const latestAccess = (store.sqlite
    .prepare("SELECT json_extract(dimensions_json, '$.access_id') AS id FROM observations WHERE source = 'crawl' AND entity_type = 'site' AND metric = 'robots_readable' AND site_id = ? ORDER BY rowid DESC LIMIT 1")
    .get(input.siteId) as { id: string | null } | undefined)?.id ?? null;
  const inLatestAccess = (o: Obs) => latestAccess === null || (JSON.parse(o.dims ?? "{}") as { access_id?: string }).access_id === latestAccess;
  const accessAgents = sites.filter((s) => s.metric === "ai_blocked_urls" && inLatestAccess(s));
  const robotsRow = sites.find((s) => s.metric === "robots_readable" && inLatestAccess(s));
  const llms = sites.find((s) => s.metric === "llms_txt_valid" && inLatestAccess(s));
  const accessChecked = accessAgents.length > 0 || robotsRow !== undefined;

  const readinessRow = sites.find((s) => s.metric === "agent_readiness" && inLatestAccess(s));

  const emptyTextPages = new Set(pick(pages, "static_text_empty", (v) => v === 1).map((p) => p.entityId)).size;

  // Findings
  const thin = pick(pages, "word_count", (v) => v < THIN_CONTENT_WORDS);
  const noAuthor = pick(pages, "has_author", (v) => v === 0);
  const noDate = pick(pages, "has_date", (v) => v === 0);
  const badH1 = pages.filter((p) => p.metric === "h1_count" && p.value !== 1);
  const skipped = pick(pages, "heading_skip", (v) => v === 1);
  const syntax = pick(pages, "jsonld_syntax_errors", (v) => v > 0);
  const missingProps = pick(pages, "missing_recommended_props", (v) => v > 0);
  const blockedAgents = accessAgents.filter((a) => a.value > 0);

  const candidates: Finding[] = [];
  if (thin.length) candidates.push(finding("geo-thin-content", `${new Set(thin.map((t) => t.entityId)).size} page(s) under ${THIN_CONTENT_WORDS} words`, "low",
    "Word count is a proxy for citable content depth. Project threshold; the count itself is measured.", thin, "inferred", "low"));
  if (noAuthor.length) candidates.push(finding("geo-no-author-signal", "Pages without an author in structured data", "low",
    "No JSON-LD item on the page has an author property. Presence check.", noAuthor, "measured"));
  if (noDate.length) candidates.push(finding("geo-no-date-signal", "Pages without a date in structured data", "low",
    "No JSON-LD item has datePublished or dateModified. Presence check.", noDate, "measured"));
  for (const a of blockedAgents) {
    const dims = JSON.parse(a.dims ?? "{}") as { user_agent?: string; sample_size?: number };
    candidates.push(finding(`aio-ai-blocked-${dims.user_agent}`,
      `AI crawler ${dims.user_agent} is blocked on ${a.value} of ${dims.sample_size} sampled URLs`, "medium",
      "robots.txt disallows this user agent for the sampled URLs. Measured from the access check.", [a], "measured"));
  }
  if (llms && llms.value === 0) candidates.push(finding("aio-llms-txt", "llms.txt missing or not valid", "low",
    "The file is absent or its first non-empty line is not an H1 title. Measured.", [llms], "measured", "high"));
  if (badH1.length) candidates.push(finding("aio-h1-count", `${new Set(badH1.map((b) => b.entityId)).size} page(s) without exactly one H1`, "low",
    "Heading structure check. Measured.", badH1, "measured"));
  if (skipped.length) candidates.push(finding("aio-heading-skip", `${new Set(skipped.map((s) => s.entityId)).size} page(s) skip heading levels`, "low",
    "A heading jumps more than one level, e.g. h1 to h3. Measured.", skipped, "measured"));
  if (syntax.length) candidates.push(finding("aeo-jsonld-syntax", `${new Set(syntax.map((s) => s.entityId)).size} page(s) with invalid JSON-LD`, "medium",
    "A JSON-LD block is not valid JSON. This is a syntax error, separate from missing recommended properties. Measured.", syntax, "measured"));
  if (missingProps.length) candidates.push(finding("aeo-missing-recommended", `${new Set(missingProps.map((m) => m.entityId)).size} page(s) missing recommended schema properties`, "low",
    "Recommended properties for the detected types are absent (list in RECOMMENDED). Missing properties, not errors. Measured.", missingProps, "measured"));

  const faq = runFaqPages(store, input.runId);
  const unresolvedFaq = faq.pages.reduce((n, p) => n + p.unresolved, 0);
  const faqIncomplete = pick(pages, "faq_incomplete", (v) => v > 0);
  const faqShort = pick(pages, "faq_short_answers", (v) => v > 0);
  const faqShared = pick(pages, "faq_shared_questions", (v) => v > 0);
  if (faqIncomplete.length) candidates.push(finding("aeo-faq-incomplete", `${faqIncomplete.length} page(s) with FAQ questions that lack a question or answer text`, "low",
    "A question in FAQPage JSON-LD has no name, or no text in acceptedAnswer. Measured.", faqIncomplete, "measured"));
  if (faqShort.length) candidates.push(finding("aeo-faq-short-answer", `${faqShort.length} page(s) with FAQ answers under ${SHORT_ANSWER_WORDS} words`, "low",
    "Project threshold. A short answer can be complete, so read it first.", faqShort, "inferred", "low"));
  if (faqShared.length) candidates.push(finding("aeo-faq-shared-question", `${faqShared.length} page(s) mark up an FAQ question that another page has too`, "low",
    "The same question text is in the FAQPage JSON-LD of two or more pages. Measured; it can be intended, for example delivery terms.", faqShared, "measured"));

  const scored = pages.filter((p) => p.metric.startsWith("readability_"));
  const hard = scored.filter((p) => p.value < HARD_BELOW);
  if (hard.length) candidates.push(finding("geo-hard-to-read", `${hard.length} page(s) with a readability score under ${HARD_BELOW}`, "low",
    "Flesch Reading Ease (English) or Ateşman (Turkish) on paragraph and list text. Published formulas with a project threshold, not a ranking factor.", hard, "inferred", "low"));
  const trust = sites.filter((s) => (JSON.parse(s.dims ?? "{}") as { run_id?: string }).run_id === input.runId);
  const absent = (metric: string) => trust.filter((s) => s.metric === metric && s.value === 0);
  if (absent("about_linked").length) candidates.push(finding("geo-no-about-page", "The home page links to no About page", "low",
    "No link on the home page has a path naming an About page (about, hakkimizda and similar). A page under another name is not recognised.", absent("about_linked"), "inferred", "medium"));
  if (absent("contact_linked").length) candidates.push(finding("geo-no-contact-page", "The home page links to no Contact page", "low",
    "No link on the home page has a path naming a Contact page (contact, iletisim and similar). A page under another name is not recognised.", absent("contact_linked"), "inferred", "medium"));
  if (absent("organization_sameas").length) candidates.push(finding("geo-no-sameas", "No Organization schema with sameAs on the crawled pages", "low",
    "sameAs links an organisation to its profiles elsewhere. Presence check on the crawled pages only.", absent("organization_sameas"), "measured"));

  const conflicts = entityConflicts(runEntityPages(store, input.runId));
  if (readinessRow && (JSON.parse(readinessRow.dims ?? "{}") as Readiness).notFoundStatus === 200)
    candidates.push(finding("geo-soft-404", "A URL that does not exist answers 200 (soft 404)", "medium",
      "Search engines and agents cannot tell a missing page from a real one. Measured on one made-up path.", [readinessRow], "measured"));

  const disagreeing = pages.filter((p) => p.metric === "entity_conflict");
  if (disagreeing.length) candidates.push(finding("geo-entity-conflict", `Organization or WebSite schema differs between pages (${conflicts.map((c) => `${c.entity} ${c.field}`).join(", ")})`, "low",
    "Two blocks for the same entity give different values. Measured; check which value is right (branches with their own @id are not compared).", disagreeing, "measured"));

  // Readability needs a declared Turkish or English page with enough prose; say how many could not be judged, and why.
  const prose = store.sqlite
    .prepare(
      `SELECT SUM(json_type(signals_json, '$.prose') IS NULL) AS older,
              SUM(json_type(signals_json, '$.prose') = 'null' OR json_extract(signals_json, '$.prose.words') < ?) AS short
       FROM crawl_results WHERE run_id = ? AND status = 200`,
    )
    .get(READABLE_MIN_WORDS, input.runId) as { older: number | null; short: number | null };
  const presence = (metric: string) => {
    const row = trust.find((s) => s.metric === metric);
    return row ? (row.value === 1 ? "present" : "absent") : "unknown (the home page was not crawled with its links)";
  };

  const { valid, problems } = validateFindings(store, input.siteId, candidates);

  const sections: string[] = [
    `# GEO / AIO / AEO audit: ${input.origin}`,
    "",
    "## Scope",
    `- Site: ${input.origin}`,
    `- Crawl run: ${input.runId}${runRow ? ` (${runRow.n} URL(s), status ${runRow.status}, started ${runRow.started})` : " (not found)"}`,
    "- Measured: direct presence and counts from crawl records and the access check. Inferred: findings that use a project threshold, labeled as such.",
    "- Not included: prompt-based AI answer testing (out of scope for v1, docs/ARCHITECTURE.md D6).",
    "",
    "## Measured",
    `- Pages with a crawl record: ${pageCount}`,
    `- Pages with structured data (any type): ${new Set(pick(pages, "structured_items", (v) => v > 0).map((p) => p.entityId)).size}`,
    `- Pages with FAQPage markup: ${new Set(pick(pages, "has_faqpage", (v) => v === 1).map((p) => p.entityId)).size}`,
    `- Pages with exactly one H1: ${new Set(pages.filter((p) => p.metric === "h1_count" && p.value === 1).map((p) => p.entityId)).size}`,
    accessChecked
      ? `- robots.txt readable: ${robotsRow?.value === 1 ? "yes" : "no"}. llms.txt valid: ${llms ? (llms.value === 1 ? "yes" : "no") : "not checked"}.`
      : "- AI crawler access: not checked. Run crawl_check_access and ingest its output.",
    "",
    "## Trust signals and readability",
    `- About page linked from the home page: ${presence("about_linked")}.`,
    `- Contact page linked from the home page: ${presence("contact_linked")}.`,
    `- Organization schema with sameAs: ${trust.some((s) => s.metric === "organization_sameas") ? presence("organization_sameas") : "unknown"}.`,
    `- Pages with a readability score: ${scored.length}${scored.length > 0 ? `; under ${HARD_BELOW}: ${hard.length}` : ""}.`,
    `- Organization and WebSite properties that differ between pages: ${conflicts.length}.`,
    ...conflicts.map((c) => `- ${c.entity} ${c.field}: ${c.values.map((v) => `"${v.value}" (${v.urls.length} page(s), e.g. ${v.urls[0]})`).join("; ")}`),
    "",
    "## Findings",
  ];
  if (valid.length === 0) sections.push("No findings met the thresholds.");
  for (const f of valid) {
    sections.push(
      `### ${f.title}`,
      `- Severity: ${f.severity}. Confidence: ${f.confidence}. Basis: ${f.basis}. Affected: ${f.affectedCount}.`,
      `- ${f.description}`,
      `- Evidence: ${f.evidenceIds.length} observation(s), first: ${f.evidenceIds.slice(0, 3).join(", ")}.`,
      "",
    );
  }

  sections.push(
    "## Structured data validation",
    "Syntax errors (JSON-LD does not parse):",
    list([...new Set(syntax.map((s) => s.entityId))]),
    "",
    "Missing recommended properties (valid JSON, property absent):",
    list([...new Set(missingProps.map((m) => m.entityId))]),
    "",
    "## Crawler access (AI user agents)",
    accessChecked
      ? [
          `robots.txt: ${robotsRow?.value === 1 ? "readable" : "unavailable (access unknown, not treated as allowed)"}.`,
          ...accessAgents.map((a) => {
            const d = JSON.parse(a.dims ?? "{}") as { user_agent?: string; sample_size?: number; blocked_urls?: string[] };
            const sample = (d.blocked_urls ?? []).slice(0, 3).join(", ");
            return `- ${d.user_agent}: blocked ${a.value} of ${d.sample_size}${sample ? `; e.g. ${sample}` : ""}`;
          }),
        ].join("\n")
      : "Not checked.",
    "",
    "## Agent readiness (emerging conventions)",
    ...readinessLines(readinessRow),
    "",
    "## Answer coverage (AEO)",
    `- Pages with FAQPage markup: ${new Set(pick(pages, "has_faqpage", (v) => v === 1).map((p) => p.entityId)).size} of ${pageCount}.`,
    "- Google Search no longer shows FAQ rich results (since May 2026). This count describes the markup only.",
    ...faqLines(faq),
    "- Question-form Search Console queries: see the Search Console report (not joined in this version).",
    "",
    "## Evidence check",
    `- Candidate findings: ${candidates.length}. Kept: ${valid.length}. Dropped: ${candidates.length - valid.length}.`,
    ...problems.map((p) => `- Dropped: ${p}`),
    "",
    "## Missing data",
    ...(pageCount === 0 ? ["- No crawl records for this run."] : []),
    ...(prose.older ? [`- ${prose.older} page(s) were crawled by an older crawler, so their readability is unknown. Crawl again.`] : []),
    ...(prose.short ? [`- Readability was not judged on ${prose.short} page(s): no Turkish or English language declared, or under ${READABLE_MIN_WORDS} words of paragraph text.`] : []),
    ...(partialCrawl ? [`- Crawl covers ${runRow.n} of ${sitemapCount} sitemap URL(s) (URL cap ${urlCap}). Findings describe the fetched pages only.`] : []),
    ...(sitemapCount > 0 && urlCap > 0 && sitemapCount === urlCap
      ? [`- Sitemap: ${sitemapCount} URLs equals the URL cap (${urlCap}). The sitemap may be truncated, so findings cover only the discovered URLs.`]
      : []),
    ...(emptyTextPages > 0
      ? [`- ${emptyTextPages} page(s) returned no text in the static HTML (likely rendered by JavaScript). They are left out of the word count, H1 and heading checks. Crawl them again with render=true to include them.`]
      : []),
    ...(unresolvedFaq > 0 ? [`- ${unresolvedFaq} FAQ question(s) point to an @id that is not on the page. They are not judged.`] : []),
    ...(accessChecked ? [] : ["- AI crawler access and llms.txt: not checked."]),
    "",
    "## Limitations",
    "- Thresholds are project-defined. They are not Google or AI platform ranking factors.",
    "- Author and date signals are read from JSON-LD only. Microdata and visible bylines are not checked.",
    "- Prompt-based AI visibility is out of scope for v1.",
    "- Search queries are not matched to pages. FAQ questions are read from JSON-LD and not compared with the visible text.",
    "",
  );
  return { report: sections.join("\n"), findings: valid, dropped: problems };
}
