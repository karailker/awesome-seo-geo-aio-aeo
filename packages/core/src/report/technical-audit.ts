// Technical audit of one crawl run (skill seo/technical-checks). Reports what was fetched and measured: counts,
// redirects, canonical, titles, hreflang alternates, and headings. Each listed URL cites its crawl_results row id.
// A URL that robots blocked is "not fetched", never "missing". Nothing is inferred from URLs that were not fetched.
import { inboundLinkLines } from "../inbound.js";
import { imageFacts, LARGE_IMAGE_BYTES, LEGACY_IMAGE_BYTES, type ImageProblem, type ListedImage } from "../images.js";
import type { Store } from "../db/store.js";
import { comparableUrl, normalizeUrl } from "../domain.js";
import { isValidHreflang } from "../hreflang.js";
import { isNoindex, isNoindexRow } from "../indexability.js";
import { linkGraph } from "../links.js";
import type { ScoreBasis } from "../scoring.js";
import { transportSummary } from "../transport.js";
import { PAGE_CHECKS, type PageSignals } from "./page-checks.js";
import { templateSection } from "./template-groups.js";

export const LIST_CAP = 20;

// Types Google Search no longer shows as a rich result, per developers.google.com/search/updates (read 2026-12-05).
// VERIFY: entries before November 2025 come from a summary of that page. The markup is not an error.
const RETIRED_TYPES: Record<string, string> = {
  FAQPage: "no longer shown (2026-05)",
  HowTo: "no longer shown (2023-09)",
  SpecialAnnouncement: "no longer shown (2025-09)",
  ClaimReview: "being phased out (2025-06)",
  PracticeProblem: "no longer shown (2026-01)",
};

// Project-defined thresholds. Search engines publish no fixed limits; they cut text by display width.
export const TITLE_MAX = 60;
export const DESCRIPTION_MAX = 160;
const URL_MAX = 100;

type Signals = {
  meta_robots?: string | null;
  x_robots_tag?: string | null;
  viewport?: boolean;
  og?: { title?: boolean; description?: boolean; image?: boolean };
  anchors?: [string, string][];
  images?: { total: number; missing_alt: number; missing_dimensions: number; list?: ListedImage[] };
  static?: { title: string | null; canonical: string | null; meta_robots: string | null; word_count: number }; // rendered pages only
  first_image_lazy?: boolean | null;
  links_without_text?: number;
};

const parseSignals = (raw: string | null): Signals | null => (raw ? (JSON.parse(raw) as Signals) : null);

const urlIssues = (url: string): string[] => {
  const path = new URL(url).pathname;
  // Percent-escapes are hex, usually uppercase ("ş" is %C5%9F); they are not uppercase letters in the path.
  return [url.length > URL_MAX ? `longer than ${URL_MAX} characters` : "", /[A-Z]/.test(path.replace(/%[0-9a-f]{2}/gi, "")) ? "uppercase in path" : "", path.includes("_") ? "underscore in path" : ""].filter(Boolean);
};

export type Row = {
  id: string;
  url: string;
  status: number | null;
  finalUrl: string | null;
  redirect: string | null;
  title: string | null;
  canonical: string | null;
  hreflang: string | null;
  headings: string | null;
  words: number | null;
  description: string | null;
  signals: string | null;
  rendered: number | null;
  errors: string | null;
  source: string;
  lastmod: string | null;
  structured: string | null;
  fetchedAt: string;
  contentHash: string | null;
};

// searchPages: page URLs from Search Console. Those missing from the crawl run were never checked.
// extraRunIds: more crawl runs to report together (for example a crawl of Search Console URLs). A URL fetched in
// several runs is reported once, from the latest fetch.
export type TechnicalInput = { siteId: string; origin: string; runId: string; extraRunIds?: string[]; searchPages?: string[]; thinWords?: number };

export type Problem = { url: string; rowId: string; detail: string };

export function rowsFor(store: Store, runIds: string[]): Row[] {
  const marks = runIds.map(() => "?").join(",");
  const rows = store.sqlite
    .prepare(
      `SELECT r.id AS id, p.url AS url, r.status AS status, r.final_url AS finalUrl, r.redirect_chain_json AS redirect,
              r.title AS title, r.canonical AS canonical, r.hreflang_json AS hreflang, r.headings_json AS headings, r.word_count AS words,
              r.errors_json AS errors, r.rendered AS rendered, r.meta_description AS description, r.signals_json AS signals, p.source AS source, p.lastmod AS lastmod, r.structured_data_json AS structured, r.fetched_at AS fetchedAt, r.content_hash AS contentHash
       FROM crawl_results r JOIN pages p ON p.id = r.page_id WHERE r.run_id IN (${marks}) ORDER BY p.url, r.fetched_at DESC`,
    )
    .all(...runIds) as Row[];
  // one row per URL: the latest fetch
  const seen = new Set<string>();
  return rows.filter((r) => (seen.has(r.url) ? false : (seen.add(r.url), true)));
}

export const parseArray = <T>(raw: string | null): T[] => {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
};

// NOT_HTML is recorded on a URL that was fetched (for example a text file). It is not a failure.
const INFORMATIONAL_CODES = ["NOT_HTML"];
const codesOf = (row: Row): string[] => parseArray<{ code: string }>(row.errors).map((e) => e.code);
const failureCodes = (row: Row): string[] => codesOf(row).filter((c) => !INFORMATIONAL_CODES.includes(c));
const isRobotBlocked = (row: Row): boolean => failureCodes(row).includes("ROBOTS_DISALLOWED");
export const isFetched = (row: Row): boolean => failureCodes(row).length === 0;
// The page's state is unknown: the server refused for rate, or the crawler stopped before asking.
export const isUnchecked = (row: Row): boolean => failureCodes(row).some((c) => c === "RATE_LIMITED" || c === "NOT_REQUESTED");
const isNotHtml = (row: Row): boolean => codesOf(row).includes("NOT_HTML");
const isErrored = (row: Row): boolean => !isFetched(row) && !isRobotBlocked(row) && !isUnchecked(row);
// HTML pages: fetched, status 200, and HTML. On-page checks apply only to these.
export const is200 = (row: Row): boolean => isFetched(row) && row.status === 200 && !isNotHtml(row);

const ANCHOR_MIN_PAGES = 3; // project-defined: below this a single wording says nothing
const ANCHOR_LISTED = 10;

// Which words the content links use for each target. Listed as facts: repeating one wording is not a problem by itself.
function anchorLines(pages: { url: string; anchors: [string, string][] | undefined }[]): string[] {
  const known = pages.filter((p) => p.anchors !== undefined);
  if (known.length === 0) return ["- Anchor texts: not collected (crawled by an older crawler)."];
  const targets = new Map<string, { from: Set<string>; texts: Map<string, string> }>();
  for (const page of known) {
    for (const [target, text] of page.anchors as [string, string][]) {
      const url = comparableUrl(target);
      if (url === comparableUrl(page.url)) continue;
      const entry = targets.get(url) ?? { from: new Set<string>(), texts: new Map<string, string>() };
      entry.from.add(page.url);
      if (!entry.texts.has(text.toLowerCase())) entry.texts.set(text.toLowerCase(), text);
      targets.set(url, entry);
    }
  }
  const linked = [...targets].filter(([, t]) => t.from.size >= ANCHOR_MIN_PAGES).sort((a, b) => b[1].from.size - a[1].from.size || a[0].localeCompare(b[0]));
  return [
    `- Pages linked from content on ${ANCHOR_MIN_PAGES} or more pages: ${linked.length}, of which with a single anchor text: ${linked.filter(([, t]) => t.texts.size === 1).length}.`,
    ...linked.slice(0, ANCHOR_LISTED).map(([url, t]) => `- ${url} — linked from ${t.from.size} page(s) with ${t.texts.size} text(s): ${[...t.texts.values()].slice(0, 5).map((v) => `"${v}"`).join(", ")}`),
  ];
}

function listLines(items: Problem[]): string[] {
  const shown = items.slice(0, LIST_CAP).map((p) => `- ${p.url} — ${p.detail} [row ${p.rowId}]`);
  if (items.length > LIST_CAP) shown.push(`- ... and ${items.length - LIST_CAP} more`);
  return shown.length > 0 ? shown : ["- none"];
}

export const pointsElsewhere = (r: Row): boolean => !!r.canonical && !!r.finalUrl && comparableUrl(r.canonical) !== comparableUrl(r.finalUrl);

// Sitemap URLs (crawled, not left unchecked) that should not be listed: error status, redirect, noindex, canonical elsewhere.
export const sitemapProblems = (inSitemap: Row[]): Problem[] =>
  inSitemap.flatMap((r) => {
    const reasons = [
      r.status !== null && r.status >= 400 ? `status ${r.status}` : "",
      parseArray<unknown>(r.redirect).length > 0 ? "redirects" : "",
      isNoindexRow(r.signals) ? "noindex" : "",
      pointsElsewhere(r) ? "canonical points elsewhere" : "",
    ].filter(Boolean);
    return reasons.length > 0 ? [{ url: r.url, rowId: r.id, detail: reasons.join(", ") }] : [];
  });

// A query URL (for example ?variant=) whose canonical is the same page without the query is working as intended.
// Pagination is not: page 2 should not point to page 1.
const isQueryVariant = (r: Row): boolean => {
  if (!r.canonical || !r.finalUrl) return false;
  const bare = new URL(r.finalUrl);
  if (!bare.search || bare.searchParams.has("page")) return false;
  bare.search = "";
  return comparableUrl(r.canonical) === comparableUrl(bare.toString());
};

const rowIds = (rows: ({ rowId: string } | { id: string })[]): string[] => [...new Set(rows.map((r) => ("rowId" in r ? r.rowId : r.id)))];
const counted = (rows: ({ rowId: string } | { id: string })[]) => ({ count: rows.length, evidenceIds: rowIds(rows) });

// Stored observations about these pages (Search Console data, when it was ingested).
function observationsOf(store: Store, siteId: string, urls: string[]): string[] {
  const rows = store.sqlite
    .prepare("SELECT id FROM observations WHERE site_id = ? AND entity_type = 'page' AND entity_id IN (SELECT value FROM json_each(?)) ORDER BY id")
    .all(siteId, JSON.stringify(urls)) as { id: string }[];
  return rows.map((r) => r.id);
}

// A counted fact for summaries. Only non-zero facts are returned. Severities are project-defined.
// evidenceIds: the crawl_results rows (or the transport observation) the count was taken from.
export type TechnicalFact = { id: string; title: string; count: number; severity: "info" | "low" | "medium" | "high"; evidenceIds?: string[] };

export function buildTechnicalReport(store: Store, input: TechnicalInput): string {
  return buildTechnicalAudit(store, input).report;
}

export function buildTechnicalAudit(store: Store, input: TechnicalInput): { report: string; facts: TechnicalFact[]; basis: ScoreBasis } {
  const runIds = [input.runId, ...(input.extraRunIds ?? [])];
  const rows = rowsFor(store, runIds);
  const fetched = rows.filter(isFetched);
  const blocked = rows.filter(isRobotBlocked);
  const errored = rows.filter(isErrored);
  const unchecked = rows.filter(isUnchecked);
  const checked = rows.filter((r) => !isUnchecked(r));
  const uncheckedCounts = [...new Set(unchecked.flatMap(failureCodes))].sort().map((c) => `${c} ${unchecked.filter((r) => failureCodes(r).includes(c)).length}`);
  const ok = rows.filter(is200);

  const errorCounts = new Map<string, number>();
  for (const row of errored) for (const code of failureCodes(row)) errorCounts.set(code, (errorCounts.get(code) ?? 0) + 1);
  const sumOk = fetched.length + blocked.length + errored.length + unchecked.length === rows.length;

  // Redirects: any fetched URL with at least one hop
  const redirected = fetched.filter((r) => parseArray<unknown>(r.redirect).length > 0);

  // Canonical: compared with the final URL, ignoring the case of percent-escapes
  // A noindex page is not shown in results, so a missing title, description or canonical on it is not a problem.
  const indexable = ok.filter((r) => !isNoindexRow(r.signals));
  const canonicalMissing = indexable.filter((r) => !r.canonical);
  const canonicalMismatch = ok.filter((r) => pointsElsewhere(r) && !isQueryVariant(r));
  const canonicalVariants = ok.filter((r) => pointsElsewhere(r) && isQueryVariant(r));
  // Titles and descriptions are judged once per page: not on redirected URLs, not on URLs that point to another one.
  const own = indexable.filter((r) => parseArray<unknown>(r.redirect).length === 0 && !pointsElsewhere(r));
  const ownIds = new Set(own.map((r) => r.id));
  const notOwn = [
    ...(indexable.length < ok.length ? [`${ok.length - indexable.length} noindex`] : []),
    ...(own.length < indexable.length ? [`${indexable.length - own.length} redirected or canonical elsewhere`] : []),
  ];

  // Titles: missing, and titles shared by more than one URL
  const titleMissing = indexable.filter((r) => !r.title);
  const titleGroups = new Map<string, Row[]>();
  for (const r of own) if (r.title) titleGroups.set(r.title, [...(titleGroups.get(r.title) ?? []), r]);
  const shared = [...titleGroups.entries()].filter(([, urls]) => urls.length > 1);

  // Hreflang: pages that list alternates. Reciprocity is not judged in this version.
  const hreflangPages = ok
    .map((r) => ({ row: r, alternates: parseArray<{ lang?: string; href?: string }>(r.hreflang) }))
    .filter((x) => x.alternates.length > 0);
  const alternateTotal = hreflangPages.reduce((n, x) => n + x.alternates.length, 0);

  // Headings: no h1 on a fetched 200 page
  // A page with no text in the static HTML is usually rendered by JavaScript; its headings are unknown, not missing.
  const noText = ok.filter((r) => !r.words && r.rendered !== 1);
  const noH1 = ok.filter((r) => (r.words || r.rendered === 1) && !parseArray<{ level: number }>(r.headings).some((h) => h.level === 1));

  // Search Console URLs are compared after the same normalisation the store applies (fragment removed).
  const crawled = new Set(rows.map((r) => r.url));
  const searchSet = new Set<string>();
  for (const u of input.searchPages ?? []) {
    try {
      searchSet.add(normalizeUrl(u));
    } catch {
      /* not an http(s) URL: ignored */
    }
  }
  const notCrawled = [...searchSet].filter((u) => !crawled.has(u)).sort();

  // Status problems: URLs that were requested but returned an error status or failed
  const statusProblems: Problem[] = errored.map((r) => {
    const hops = parseArray<unknown>(r.redirect).length;
    const where = hops > 0 ? `, after ${hops} redirect hop(s) to ${r.finalUrl ?? "unknown"}` : "";
    return { url: r.url, rowId: r.id, detail: `${r.status ?? "no response"} ${failureCodes(r).join(", ")}${where}` };
  });

  const robotsUnknown = rows.filter((r) => codesOf(r).includes("ROBOTS_UNAVAILABLE"));
  const notHtml = rows.filter((r) => codesOf(r).includes("NOT_HTML"));
  const extractFailed = rows.filter((r) => codesOf(r).includes("EXTRACT_FAILED"));

  // Page signals: only pages whose run recorded them are judged.
  const signalled = ok.flatMap((r) => {
    const s = parseSignals(r.signals);
    return s ? [{ r, s }] : [];
  });
  const where = (pick: (x: { r: Row; s: Signals }) => string | false): Problem[] =>
    signalled.flatMap((x) => {
      const detail = pick(x);
      return detail ? [{ url: x.r.url, rowId: x.r.id, detail }] : [];
    });
  const noindexAll = where(({ s }) => {
    const from = [isNoindex(s.meta_robots) ? `meta robots "${s.meta_robots}"` : "", isNoindex(s.x_robots_tag) ? `X-Robots-Tag "${s.x_robots_tag}"` : ""].filter(Boolean);
    return from.length > 0 && from.join(", ");
  });
  // A noindex page the sitemap lists contradicts itself. A noindex page found only through links or Search Console
  // is often intended (login, account pages), so it is information, not a problem.
  const sitemapRowIds = new Set(ok.filter((r) => r.source === "sitemap").map((r) => r.id));
  const noindex = noindexAll.filter((p) => sitemapRowIds.has(p.rowId));
  const noindexElsewhere = noindexAll.filter((p) => !sitemapRowIds.has(p.rowId));
  const viewportMissing = where(({ s }) => s.viewport === false && "no viewport meta tag");
  const ogMissing = where(({ s }) => {
    const missing = Object.entries(s.og ?? {}).filter(([, present]) => !present).map(([k]) => `og:${k}`);
    return missing.length > 0 && `missing ${missing.join(", ")}`;
  });
  const altMissing = where(({ s }) => !!s.images?.missing_alt && `${s.images.missing_alt} of ${s.images.total} image(s) have no alt attribute`);
  const dimensionsMissing = where(({ s }) => !!s.images?.missing_dimensions && `${s.images.missing_dimensions} of ${s.images.total} image(s) lack width or height`);
  const descriptionMissing = where(({ r }) => ownIds.has(r.id) && !r.description && "no meta description");
  const descriptionLong = where(({ r }) => ownIds.has(r.id) && (r.description?.length ?? 0) > DESCRIPTION_MAX && `${r.description?.length} characters`);
  const titleLong = where(({ r }) => ownIds.has(r.id) && (r.title?.length ?? 0) > TITLE_MAX && `${r.title?.length} characters`);
  const firstImageLazy = where(({ s }) => s.first_image_lazy === true && "the first image in the main content has loading=lazy");
  const linksNoText = where(({ s }) => !!s.links_without_text && `${s.links_without_text} link(s) have no text, label or image alt`);
  const olderSignals = signalled.filter((x) => x.s.links_without_text === undefined).length;
  const olderDocuments = signalled.filter((x) => !(x.s as PageSignals).doc).length;
  const pageChecks = PAGE_CHECKS.map((check) => ({
    check,
    found: where(({ r, s }) => check.find({ row: r, signals: s as PageSignals, own: ownIds.has(r.id), queryVariant: isQueryVariant(r) })),
  }));
  const urlProblems = ok.flatMap((r) => {
    const issues = urlIssues(r.url);
    return issues.length > 0 ? [{ url: r.url, rowId: r.id, detail: issues.join(", ") }] : [];
  });
  const unsignalled = ok.length - signalled.length;
  const anchors = anchorLines(signalled.map(({ r, s }) => ({ url: r.url, anchors: s.anchors })));
  const images = imageFacts(store, input.siteId, signalled.map(({ r, s }) => ({ id: r.id, url: r.url, images: s.images?.list ?? [] })));
  const unlisted = signalled.filter((x) => x.s.images?.list === undefined).length;
  const imageProblems = (items: ImageProblem[]): Problem[] => items.map((p) => ({ url: p.url, rowId: p.rowIds[0] as string, detail: p.detail }));
  // Evidence of an image fact: the pages that show the image, and the check that measured it.
  const imageFact = (items: ImageProblem[], measured = true) => ({
    count: items.length,
    evidenceIds: [...new Set(items.flatMap((p) => p.rowIds)), ...(measured && items.length > 0 && images.observationId ? [images.observationId] : [])],
  });
  const compared = signalled.filter((x) => x.s.static);
  const renderDiffers = where(({ r, s }) => {
    const raw = s.static;
    if (!raw) return false;
    const changed = [
      raw.title !== r.title ? "title" : "",
      raw.canonical !== r.canonical ? "canonical" : "",
      (raw.meta_robots ?? null) !== (s.meta_robots ?? null) ? "meta robots" : "",
      // project-defined: less than half of the rendered words are in the static HTML
      raw.word_count < (r.words ?? 0) / 2 ? `text (${raw.word_count} words static, ${r.words} rendered)` : "",
    ].filter(Boolean);
    return changed.length > 0 && changed.join(", ");
  });
  const transport = transportSummary(store, input.siteId);
  const graph = linkGraph(checked, input.origin);
  const brokenLinks: Problem[] = graph.broken.map((b) => ({
    url: b.row.url, rowId: b.row.id, detail: `${b.row.status}, linked from ${b.from[0]}${b.from.length > 1 ? ` and ${b.from.length - 1} more` : ""}`,
  }));
  const orphans: Problem[] = graph.orphans.map((r) => ({ url: r.url, rowId: r.id, detail: "no internal link from a crawled page" }));
  const deep: Problem[] = graph.deep.map((d) => ({ url: d.row.url, rowId: d.row.id, detail: `${d.clicks} clicks from the home page` }));
  const block = (label: string, items: Problem[]) => [`- ${label}: ${items.length}.`, ...listLines(items)];

  // hreflang: judged for pages that list alternates. Return links and targets only for crawled pages.
  const byUrl = new Map(checked.map((r) => [r.url, r]));
  const norm = (url: string) => {
    try {
      return normalizeUrl(url);
    } catch {
      return url;
    }
  };
  const alternatesOf = (r: Row) => parseArray<{ lang?: string; href?: string }>(r.hreflang);
  const hreflangCode: Problem[] = [];
  const hreflangSelf: Problem[] = [];
  const hreflangReturn: Problem[] = [];
  const hreflangTarget: Problem[] = [];
  const hreflangDefault: Problem[] = [];
  const hreflangCanonical: Problem[] = [];
  // A query variant that points at the page without the query is working as intended.
  const canonicalElsewhere = (r: Row) => pointsElsewhere(r) && !isQueryVariant(r);
  for (const { row, alternates } of hreflangPages) {
    const self = new Set([row.url, norm(row.finalUrl ?? row.url)]);
    const add = (list: Problem[], detail: string) => list.push({ url: row.url, rowId: row.id, detail });
    const bad = alternates.map((a) => a.lang ?? "").filter((code) => !isValidHreflang(code));
    if (bad.length > 0) add(hreflangCode, `invalid code(s): ${bad.join(", ")}`);
    const hrefs = new Set(alternates.map((a) => norm(a.href ?? "")));
    if (![...self].some((u) => hrefs.has(u))) add(hreflangSelf, "does not list itself");
    const codes = alternates.map((a) => (a.lang ?? "").toLowerCase());
    if (new Set(codes).size > 1 && !codes.includes("x-default")) add(hreflangDefault, "no x-default entry");
    if (canonicalElsewhere(row)) add(hreflangCanonical, `lists alternates but its canonical is ${row.canonical}`);
    for (const href of hrefs) {
      const target = byUrl.get(href);
      if (!target || self.has(href)) continue;
      if (canonicalElsewhere(target)) add(hreflangCanonical, `alternate ${href} has its canonical at ${target.canonical}`);
      if (target.status !== 200 || parseArray<unknown>(target.redirect).length > 0) add(hreflangTarget, `alternate ${href} answers ${target.status} or redirects`);
      else if (!alternatesOf(target).some((a) => self.has(norm(a.href ?? "")))) add(hreflangReturn, `no return link from ${href}`);
    }
  }

  // Sitemap URLs that were crawled and should not be listed
  const inSitemap = checked.filter((r) => r.source === "sitemap");
  const sitemapTotal = (store.sqlite.prepare("SELECT COUNT(*) AS n FROM pages WHERE site_id = ? AND source = 'sitemap'").get(input.siteId) as { n: number }).n;
  const sitemapBad = sitemapProblems(inSitemap);
  const urlCap = (store.sqlite.prepare("SELECT url_cap AS n FROM sites WHERE id = ?").get(input.siteId) as { n: number } | undefined)?.n;
  const sitemapCapped = urlCap !== undefined && sitemapTotal === urlCap;
  const futureLastmod: Problem[] = inSitemap
    .filter((r) => r.lastmod && Date.parse(r.lastmod) > Date.parse(r.fetchedAt) + 86_400_000)
    .map((r) => ({ url: r.url, rowId: r.id, detail: `lastmod ${r.lastmod} is after the crawl` }));

  const retired: Problem[] = ok.flatMap((r) => {
    const types = parseArray<{ type?: string | null }>(r.structured).flatMap((i) => (i.type ?? "").split(",").map((t) => t.split("/").pop() ?? ""));
    const found = [...new Set(types)].filter((t) => t in RETIRED_TYPES);
    return found.length > 0 ? [{ url: r.url, rowId: r.id, detail: found.map((t) => `${t}: ${RETIRED_TYPES[t]}`).join("; ") }] : [];
  });

  const sitemapUrls = (store.sqlite.prepare("SELECT url FROM pages WHERE site_id = ? AND source = 'sitemap'").all(input.siteId) as { url: string }[]).map((p) => p.url);
  const templates = templateSection({ rows: own, crawledUrls: ok.map((r) => r.url), excluded: notOwn, sitemapUrls, inlinks: graph.judged ? graph.inlinkCount : null, minMainWords: input.thinWords });

  const lines: string[] = [
    `# Technical audit: ${input.origin}`,
    "",
    "## Scope",
    `- Crawl run${runIds.length > 1 ? "s" : ""}: ${runIds.join(", ")}`,
    `- Pages rendered in a browser: ${rows.filter((r) => r.rendered === 1).length} of ${rows.length}.`,
    `- URLs in the run: ${rows.length}. Run status: ${errored.length + unchecked.length > 0 ? (unchecked.length > 0 ? "partial (some URLs were not checked)" : "partial (some URLs failed)") : "completed"}.`,
    "- Measured from the crawl. Project-defined checks; not Google ranking factors.",
    "",
    "## Counts",
    `- Fetched (no failures): ${fetched.length}, of which HTML pages with status 200: ${ok.length}, of which not HTML: ${fetched.filter(isNotHtml).length}.`,
    `- Robots-blocked (not fetched): ${blocked.length}.`,
    ...blocked.slice(0, LIST_CAP).map((r) => `- ${r.url} — robots-blocked, not fetched`),
    `- Errors (not fetched): ${errored.length}.${errorCounts.size > 0 ? ` By code: ${[...errorCounts.entries()].map(([c, n]) => `${c} ${n}`).join(", ")}.` : ""}`,
    `- Check: fetched + robots-blocked + errors + not checked = ${fetched.length} + ${blocked.length} + ${errored.length} + ${unchecked.length} = ${rows.length} URLs in the run: ${sumOk ? "matches" : "DOES NOT MATCH"}.`,
    "",
    "## Status problems",
    `- URLs with an error status: ${statusProblems.length}.`,
    ...listLines(statusProblems),
    "",
    "## Redirects",
    `- URLs with one or more redirect hops: ${redirected.length}.`,
    ...listLines(
      redirected.map((r) => {
        const hops = parseArray<unknown>(r.redirect).length;
        return { url: r.url, rowId: r.id, detail: `${hops} hop(s), final status ${r.status} at ${r.finalUrl ?? "unknown"}` };
      }),
    ),
    "",
    "## Canonical",
    `- Missing canonical (200 pages): ${canonicalMissing.length}.${indexable.length < ok.length ? ` ${ok.length - indexable.length} noindex page(s) are not judged.` : ""}`,
    ...listLines(canonicalMissing.map((r) => ({ url: r.url, rowId: r.id, detail: "no canonical link" }))),
    `- Canonical differs from the final URL (200 pages): ${canonicalMismatch.length}.`,
    ...listLines(canonicalMismatch.map((r) => ({ url: r.url, rowId: r.id, detail: `canonical ${r.canonical}, final ${r.finalUrl}` }))),
    `- Query URLs whose canonical is the same page without the query (expected, not counted above): ${canonicalVariants.length}.`,
    "",
    "## Titles",
    `- Titles and descriptions are judged on ${own.length} of ${ok.length} page(s): redirected URLs, URLs whose canonical points elsewhere and noindex pages are left out.`,
    `- Missing title (200 pages): ${titleMissing.length}.`,
    ...listLines(titleMissing.map((r) => ({ url: r.url, rowId: r.id, detail: "no title" }))),
    `- Titles shared by more than one URL: ${shared.length} title(s) on ${shared.reduce((n, [, urls]) => n + urls.length, 0)} URL(s).`,
    ...listLines(
      shared.flatMap(([title, urls]) => urls.map((r) => ({ url: r.url, rowId: r.id, detail: `shared title "${title}"` }))),
    ),
    "",
    "## Template groups",
    ...templates.lines,
    "",
    "## Hreflang",
    `- Pages listing alternates: ${hreflangPages.length} (${alternateTotal} alternate link(s)). Return links and targets are judged only for crawled pages.`,
    ...listLines(
      hreflangPages.map((x) => ({
        url: x.row.url,
        rowId: x.row.id,
        detail: `alternates: ${x.alternates.map((a) => a.lang ?? "?").join(", ")}`,
      })),
    ),
    "",
    ...block("Invalid hreflang codes", hreflangCode),
    ...block("Pages not listing themselves", hreflangSelf),
    ...block("Missing return links", hreflangReturn),
    ...block("Alternates that fail or redirect", hreflangTarget),
    ...block("Canonical conflicts", hreflangCanonical),
    ...block("Several languages without x-default", hreflangDefault),
    "",
    "## Sitemap",
    `- Sitemap URLs checked in this run: ${inSitemap.length}${sitemapTotal > inSitemap.length ? ` of ${sitemapTotal}` : ""}.`,
    ...block("Listed URLs that should not be listed", sitemapBad),
    ...block("lastmod in the future", futureLastmod),
    "",
    "## Structured data types",
    "- Types Google no longer shows as a rich result. The markup is valid and may serve other consumers.",
    ...block("Pages with such a type", retired),
    "",
    "## Page checks",
    `- ${PAGE_CHECKS.length} document, link and address checks ran (docs/SCORING.md). Only those with a result are listed.`,
    ...pageChecks.filter((x) => x.found.length > 0).flatMap((x) => block(x.check.label, x.found)),
    "",
    "## Headings",
    `- 200 pages with no h1: ${noH1.length}.`,
    ...listLines(noH1.map((r) => ({ url: r.url, rowId: r.id, detail: "no h1" }))),
    "",
    "## Indexability",
    ...block("200 pages with noindex that the sitemap lists", noindex),
    ...block("200 pages with noindex found only through links or Search Console (often intended)", noindexElsewhere),
    "",
    "## On-page signals",
    `- Judged on ${signalled.length} of ${ok.length} HTML page(s). Length and URL limits are project-defined.`,
    ...block("No viewport meta tag", viewportMissing),
    ...block("Missing Open Graph tags", ogMissing),
    ...block("Images without alt", altMissing),
    ...block("Images without width or height", dimensionsMissing),
    ...block("No meta description", descriptionMissing),
    ...block(`Meta description over ${DESCRIPTION_MAX} characters`, descriptionLong),
    ...block(`Title over ${TITLE_MAX} characters`, titleLong),
    ...block("URL hygiene", urlProblems),
    ...block("First image in the main content is lazy-loaded", firstImageLazy),
    ...block("Links without text", linksNoText),
    "",
    "## Images",
    ...images.lines,
    ...block(`Images over ${LARGE_IMAGE_BYTES.toLocaleString("en-US")} bytes`, imageProblems(images.large)),
    ...block(`JPEG, PNG or GIF over ${LEGACY_IMAGE_BYTES.toLocaleString("en-US")} bytes with no AVIF or WebP`, imageProblems(images.legacy)),
    ...block("Image URLs that answer 404 or 410", imageProblems(images.broken)),
    ...block("Alt text that is a file name", imageProblems(images.altFileName)),
    "",
    "## Internal links",
    `- Links read from ${graph.sources} page(s).`,
    ...block("Linked URLs that return an error", brokenLinks),
    ...anchors,
    ...(graph.judged
      ? [...block("Orphan pages", orphans), ...block("Pages more than 3 clicks from the home page (project-defined)", deep)]
      : ["- Orphan pages and click depth: not judged (links or the home page are missing, or link targets were not crawled)."]),
    "",
    "## Inbound links",
    ...inboundLinkLines(store, input.siteId, input.origin),
    "",
    "## Transport and security",
    ...(transport ? transport.lines : ["- not checked (no transport result given)."]),
    "",
    "## Raw and rendered HTML",
    `- Compared on ${compared.length} rendered page(s).`,
    ...block("Pages where JavaScript changes what is seen", renderDiffers),
    "",
    "## Coverage",
    `- Search Console pages not in this crawl run: ${input.searchPages ? notCrawled.length : "not checked (no Search Console file given)"}.${input.searchPages ? " Their status, redirects and canonical were not checked." : ""}`,
    ...(input.searchPages ? notCrawled.map((u) => `- ${u} — not crawled`).slice(0, LIST_CAP) : []),
    ...(input.searchPages && notCrawled.length > LIST_CAP ? [`- ... and ${notCrawled.length - LIST_CAP} more`] : []),
    "",
    "## Missing data",
    ...(unchecked.length > 0
      ? [`- ${unchecked.length} URL(s) were not checked (${uncheckedCounts.join(", ")}): the site limited the crawl or it stopped early. Their state is unknown; crawl them again later.`]
      : []),
    ...(sitemapTotal > inSitemap.length
      ? [`- Only ${inSitemap.length} of ${sitemapTotal} sitemap URL(s) were checked in this run (URL cap or crawl limits). Findings describe the checked pages only.`]
      : []),
    ...(own.length < ok.length
      ? [`- Titles and descriptions were not judged on ${ok.length - own.length} of ${ok.length} page(s): ${notOwn.join(", ")}.`]
      : []),
    ...(ok.length > 0 && !rows.some((r) => r.rendered === 1)
      ? ["- No page was rendered in a browser, so content added only by scripts is not checked."]
      : []),
    ...(sitemapCapped
      ? [`- The stored sitemap list has exactly ${urlCap} URL(s), the URL cap. The sitemap may list more; raise urlCap and discover it again.`]
      : []),
    ...templates.missing.map((m) => `- ${m}`),
    ...images.missing.map((m) => `- ${m}`),
    ...(unlisted > 0 ? [`- ${unlisted} page(s) were crawled by an older crawler: their images are not listed.`] : []),
    ...(olderSignals > 0 ? [`- ${olderSignals} page(s) were crawled by an older crawler: lazy first images and links without text are unknown for them.`] : []),
    ...(olderDocuments > 0 ? [`- ${olderDocuments} page(s) were crawled by an older crawler: the document and link checks under "Page checks" did not run on them.`] : []),
    ...(transport && transport.unknown.length > 0 ? [`- Transport check: unknown for ${transport.unknown.join(", ")}.`] : []),
    ...(graph.uncrawled.length > 0
      ? [`- ${graph.uncrawled.length} internal link target(s) were not crawled, so orphan pages, click depth and their status are unknown. Run link-urls and crawl them.`]
      : []),
    ...(unsignalled > 0
      ? [`- ${unsignalled} page(s) were crawled without page signals (older crawler), so noindex, viewport, social tags and images are unknown for them. Crawl again.`]
      : []),
    ...(robotsUnknown.length > 0
      ? [`- Robots status unknown for ${robotsUnknown.length} URL(s) (ROBOTS_UNAVAILABLE). Access is unknown; these are not treated as allowed or blocked.`]
      : []),
    ...(noText.length > 0
      ? [`- ${noText.length} page(s) returned no text in the static HTML (likely rendered by JavaScript). Their headings are unknown, so they are not counted as missing an h1. Crawl them again with render=true.`]
      : []),
    ...(input.searchPages && notCrawled.length > 0
      ? [`- ${notCrawled.length} Search Console page(s) were not crawled, so their status, redirects and canonical are unknown.`]
      : []),
    ...(notHtml.length > 0 ? [`- ${notHtml.length} URL(s) are not HTML (NOT_HTML): no on-page fields for them.`] : []),
    ...(extractFailed.length > 0 ? [`- ${extractFailed.length} URL(s) failed extraction (EXTRACT_FAILED): no on-page fields for them.`] : []),
    ...(blocked.length > 0 ? [`- ${blocked.length} URL(s) were robots-blocked and not fetched. They are not counted as missing.`] : []),
    "",
  ];
  const facts: TechnicalFact[] = [
    ...pageChecks.map(({ check, found }) => ({ id: check.id, title: check.title, ...counted(found), severity: check.severity })),
    { id: "technical-noindex", title: "page(s) are set to noindex and listed in the sitemap", ...counted(noindex), severity: "high" as const },
    { id: "technical-noindex-other", title: "page(s) are set to noindex and not in the sitemap", ...counted(noindexElsewhere), severity: "info" as const },
    { id: "technical-viewport-missing", title: "page(s) have no viewport meta tag", ...counted(viewportMissing), severity: "medium" as const },
    { id: "technical-img-alt-missing", title: "page(s) have images without alt", ...counted(altMissing), severity: "low" as const },
    { id: "technical-img-dimensions-missing", title: "page(s) have images without width or height", ...counted(dimensionsMissing), severity: "info" as const },
    { id: "technical-img-large", title: "image(s) are larger than 200,000 bytes", ...imageFact(images.large), severity: "low" as const },
    { id: "technical-img-legacy", title: "image(s) are served only as JPEG, PNG or GIF", ...imageFact(images.legacy), severity: "info" as const },
    { id: "technical-img-broken", title: "image URL(s) answer 404 or 410", ...imageFact(images.broken), severity: "medium" as const },
    { id: "technical-img-alt-filename", title: "image(s) have a file name as alt text", ...imageFact(images.altFileName, false), severity: "info" as const },
    { id: "technical-og-missing", title: "page(s) lack Open Graph tags", ...counted(ogMissing), severity: "info" as const },
    { id: "technical-description-missing", title: "page(s) have no meta description", ...counted(descriptionMissing), severity: "low" as const },
    { id: "technical-description-long", title: "page(s) have a long meta description", ...counted(descriptionLong), severity: "info" as const },
    { id: "technical-title-long", title: "page(s) have a long title", ...counted(titleLong), severity: "info" as const },
    { id: "technical-url-hygiene", title: "URL(s) are long or use uppercase or underscores", ...counted(urlProblems), severity: "info" as const },
    { id: "technical-first-image-lazy", title: "page(s) lazy-load the first image of the main content", ...counted(firstImageLazy), severity: "low" as const },
    { id: "technical-links-no-text", title: "page(s) have links without text", ...counted(linksNoText), severity: "info" as const },
    { id: "technical-links-broken", title: "linked URL(s) return an error", ...counted(brokenLinks), severity: "medium" as const },
    { id: "technical-links-orphan", title: "page(s) have no internal link", ...counted(orphans), severity: "low" as const },
    { id: "technical-links-deep", title: "page(s) are more than 3 clicks deep", ...counted(deep), severity: "info" as const },
    { id: "technical-tls-problem", title: "certificate problem (invalid or expiring within 14 days)", count: transport?.counts.tlsProblem ?? 0, evidenceIds: transport ? [transport.observationId] : [], severity: "high" as const },
    { id: "technical-http-not-redirected", title: "host serves HTTP without redirecting to HTTPS", count: transport?.counts.httpNotRedirected ?? 0, evidenceIds: transport ? [transport.observationId] : [], severity: "medium" as const },
    { id: "technical-two-hosts", title: "pair of www and non-www hosts both serving pages", count: transport?.counts.twoHosts ?? 0, evidenceIds: transport ? [transport.observationId] : [], severity: "low" as const },
    { id: "technical-security-headers", title: "security header(s) are missing", count: transport?.counts.headersMissing ?? 0, evidenceIds: transport ? [transport.observationId] : [], severity: "info" as const },
    { id: "technical-render-differs", title: "page(s) differ between static and rendered HTML", ...counted(renderDiffers), severity: "low" as const },
    { id: "technical-sitemap-not-indexable", title: "sitemap URL(s) should not be listed", ...counted(sitemapBad), severity: "medium" as const },
    { id: "technical-sitemap-lastmod-future", title: "sitemap URL(s) have a lastmod in the future", ...counted(futureLastmod), severity: "info" as const },
    { id: "technical-hreflang-code", title: "page(s) use an invalid hreflang code", ...counted(hreflangCode), severity: "medium" as const },
    { id: "technical-hreflang-self", title: "page(s) do not list themselves in hreflang", ...counted(hreflangSelf), severity: "low" as const },
    { id: "technical-hreflang-return", title: "hreflang return link(s) are missing", ...counted(hreflangReturn), severity: "medium" as const },
    { id: "technical-hreflang-target", title: "hreflang alternate(s) fail or redirect", ...counted(hreflangTarget), severity: "medium" as const },
    { id: "technical-hreflang-canonical", title: "hreflang canonical conflict(s)", ...counted(hreflangCanonical), severity: "medium" as const },
    { id: "technical-hreflang-x-default", title: "page(s) list several languages without x-default", ...counted(hreflangDefault), severity: "info" as const },
    { id: "technical-schema-retired", title: "page(s) use a type Google no longer shows", ...counted(retired), severity: "info" as const },
    { id: "technical-status-problems", title: "URL(s) returned an error status", ...counted(statusProblems), severity: "medium" as const },
    { id: "technical-search-pages-not-crawled", title: "Search Console page(s) were not crawled", count: input.searchPages ? notCrawled.length : 0, evidenceIds: input.searchPages ? observationsOf(store, input.siteId, notCrawled) : [], severity: "medium" as const },
    { id: "technical-canonical-missing", title: "page(s) have no canonical", ...counted(canonicalMissing), severity: "low" as const },
    { id: "technical-canonical-differs", title: "page(s) have a canonical that differs from the final URL", ...counted(canonicalMismatch), severity: "low" as const },
    { id: "technical-titles-shared", title: "title(s) are shared by more than one URL", count: shared.length, evidenceIds: rowIds(shared.flatMap(([, urls]) => urls)), severity: "low" as const },
    { id: "technical-title-missing", title: "page(s) have no title", ...counted(titleMissing), severity: "low" as const },
    { id: "technical-no-h1", title: "page(s) have no h1", ...counted(noH1), severity: "low" as const },
    { id: "technical-static-text-empty", title: "page(s) returned no static text (likely rendered by JavaScript)", ...counted(noText), severity: "info" as const },
    { id: "technical-redirects", title: "URL(s) redirect", ...counted(redirected), severity: "info" as const },
    ...templates.facts,
  ].filter((f) => f.count > 0);
  return { report: lines.join("\n"), facts, basis: { pages: ok.length, unsignalled, errored: errored.length + unchecked.length, urls: rows.length, sitemapChecked: inSitemap.length, sitemapTotal } };
}
