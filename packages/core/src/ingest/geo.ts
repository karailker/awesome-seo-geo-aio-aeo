// P6: turns crawl results and an AI access report into observations (source 'crawl').
// Findings cite these observation ids, so the evidence gate applies. Ids are deterministic:
// deriving the same run twice updates values in place.
import { createHash } from "node:crypto";
import { readability, type Prose } from "../analysis/content.js";
import { entityConflicts, ORGANIZATION_TYPES, type EntityPage } from "../analysis/entity.js";
import { faqQuestions, isIncomplete, isShortAnswer, sharedQuestions, type FaqQuestion, type SharedQuestion } from "../analysis/faq.js";
import { comparableUrl } from "../domain.js";
import { observations } from "../db/schema.js";
import { assertNotAnotherSite, withTransaction, type Store } from "../db/store.js";
import { z } from "zod";

// Schema.org properties that Google and other engines list as recommended, per type (project-defined list).
// Source: schema.org type pages; VERIFY before a published report.
export const RECOMMENDED: Record<string, string[]> = {
  Article: ["headline", "datePublished", "author", "image"],
  NewsArticle: ["headline", "datePublished", "author", "image"],
  BlogPosting: ["headline", "datePublished", "author", "image"],
  Product: ["name", "image", "offers"],
  FAQPage: ["mainEntity"],
};

type Item = { syntax: string; type: string | null; item: Record<string, unknown> };

// Paths that name an About or a Contact page (Turkish and English), matched on any segment of the decoded path.
const ABOUT_PATH = /\/(about|about-us|hakkimizda|hakkımızda|hakkinda|hakkında|kurumsal)(\/|\.|$)/i;
const CONTACT_PATH = /\/(contact|contact-us|iletisim|iletişim|bize-ulasin|bize-ulaşın)(\/|\.|$)/i;

const pathOf = (url: string): string => {
  try {
    return decodeURIComponent(new URL(url).pathname);
  } catch {
    return url;
  }
};

const id = (...parts: string[]) => createHash("sha256").update(parts.join("|")).digest("hex");

export function jsonLdItems(raw: unknown): Item[] {
  if (typeof raw !== "string") return [];
  try {
    const parsed = JSON.parse(raw) as Item[];
    return Array.isArray(parsed) ? parsed.filter((i) => i.syntax === "json-ld") : [];
  } catch {
    return [];
  }
}

// A JSON-LD block may wrap its nodes in "@graph". The extractor records the wrapper with type null, so the nodes
// inside it are expanded here to be checked like top-level items. The wrapper itself stays in the list.
export function expandNodes(items: Item[]): Item[] {
  const out: Item[] = [];
  for (const it of items) {
    out.push(it);
    const graph = it.item["@graph"];
    if (!Array.isArray(graph)) continue;
    for (const node of graph) {
      if (node === null || typeof node !== "object" || Array.isArray(node)) continue;
      const obj = node as Record<string, unknown>;
      const t = obj["@type"];
      const type =
        typeof t === "string" ? t : Array.isArray(t) ? t.filter((x): x is string => typeof x === "string").join(",") : null;
      out.push({ syntax: it.syntax, type, item: obj });
    }
  }
  return out;
}

// Author and date signals apply to article-like pages only. A product or a tool page has no byline; counting it
// as missing would report every product page.
const ARTICLE_TYPES = ["Article", "NewsArticle", "BlogPosting"];

export function isArticlePage(items: Item[]): boolean {
  return items.some((i) => i.type?.split(",").some((t) => ARTICLE_TYPES.includes(t)) ?? false);
}

export function missingRecommended(items: Item[]): number {
  let missing = 0;
  for (const it of items) {
    const type = it.type?.split(",")[0];
    const required = type ? RECOMMENDED[type] : undefined;
    if (!required) continue;
    for (const key of required) if (!(key in it.item)) missing += 1;
  }
  return missing;
}

export function hasJsonLdType(items: Item[], type: string): boolean {
  return items.some((i) => i.type?.split(",").includes(type));
}

type Row = {
  id: string;
  url: string;
  status: number | null;
  word_count: number | null;
  headings_json: string | null;
  structured_data_json: string | null;
  robots_allowed: number | null;
  canonical: string | null;
  errors_json: string | null;
  rendered: number | null;
  jsonld_syntax_errors: number | null;
  fetched_at: string;
  signals_json: string | null;
};

// The HTML pages of a run with their JSON-LD nodes, for comparisons across pages.
export function runEntityPages(store: Store, runId: string): EntityPage[] {
  const rows = store.sqlite
    .prepare("SELECT p.url AS url, r.structured_data_json AS data FROM crawl_results r JOIN pages p ON p.id = r.page_id WHERE r.run_id = ? AND r.status = 200 ORDER BY p.url")
    .all(runId) as { url: string; data: string | null }[];
  return rows.map((r) => ({ url: r.url, nodes: expandNodes(jsonLdItems(r.data)) }));
}

export type FaqPage = { url: string; questions: FaqQuestion[]; unresolved: number };

// The pages of a run with FAQPage markup, and the questions two or more of them share. A redirected URL or one whose
// canonical is another URL (a query variant) is the same page again, so it shares nothing.
export function runFaqPages(store: Store, runId: string): { pages: FaqPage[]; shared: SharedQuestion[] } {
  const rows = store.sqlite
    .prepare("SELECT p.url AS url, r.final_url AS finalUrl, r.canonical AS canonical FROM crawl_results r JOIN pages p ON p.id = r.page_id WHERE r.run_id = ?")
    .all(runId) as { url: string; finalUrl: string | null; canonical: string | null }[];
  const own = new Set(rows.filter((r) => [r.finalUrl, r.canonical].every((u) => !u || comparableUrl(u) === comparableUrl(r.url))).map((r) => r.url));
  const pages = runEntityPages(store, runId).flatMap(({ url, nodes }) => {
    const faq = faqQuestions(nodes);
    return faq ? [{ url, ...faq }] : [];
  });
  return { pages, shared: sharedQuestions(pages.filter((p) => own.has(p.url))) };
}

export function deriveCrawlObservations(store: Store, siteId: string, runId: string): number {
  const rows = store.sqlite
    .prepare(
      `SELECT r.id, p.url, r.status, r.word_count, r.headings_json, r.structured_data_json,
              r.robots_allowed, r.canonical, r.jsonld_syntax_errors, r.fetched_at, r.errors_json, r.rendered, r.signals_json
       FROM crawl_results r JOIN pages p ON p.id = r.page_id WHERE r.run_id = ?`,
    )
    .all(runId) as Row[];

  const origin = (store.sqlite.prepare("SELECT canonical_origin AS o FROM sites WHERE id = ?").get(siteId) as { o: string }).o;
  const home = comparableUrl(`${origin}/`);

  // Site-wide signals: null until something was crawled that can answer them.
  let homeLinks: string[] | null = null;
  let htmlPages = 0;
  let sameAs = 0;
  const entityPages: (EntityPage & { collectedAt: string })[] = [];

  let written = 0;
  const put = (observationId: string, entityType: "page" | "site", entityId: string, metric: string, value: number | null, collectedAt: string) => {
    // Not applicable or unknown now: remove a value an earlier derivation stored (a rule may have narrowed).
    if (value === null) {
      store.sqlite.prepare("DELETE FROM observations WHERE id = ?").run(observationId);
      return;
    }
    store.db
      .insert(observations)
      .values({
        id: observationId,
        siteId,
        source: "crawl",
        entityType,
        entityId,
        metric,
        value,
        unit: null,
        periodStart: null,
        periodEnd: null,
        collectedAt,
        freshness: "snapshot",
        dimensionsJson: JSON.stringify({ run_id: runId }),
        provenanceJson: JSON.stringify({ run_id: runId, tool: "crawl_fetch_pages" }),
      })
      .onConflictDoUpdate({ target: observations.id, set: { value, collectedAt } })
      .run();
    written += 1;
  };

  const faq = runFaqPages(store, runId);
  const faqByUrl = new Map(faq.pages.map((p) => [p.url, p.questions]));
  const sharedByUrl = new Map<string, number>();
  for (const url of faq.shared.flatMap((s) => s.urls)) sharedByUrl.set(url, (sharedByUrl.get(url) ?? 0) + 1);

  withTransaction(store, () => {
    for (const row of rows) {
      const questions = faqByUrl.get(row.url);
      const headings = JSON.parse(row.headings_json ?? "[]") as { level: number }[];
      const items = jsonLdItems(row.structured_data_json);
      const nodes = expandNodes(items);
      const h1 = headings.filter((h) => h.level === 1).length;
      // Heading order and text volume are judged on the main content when the crawler found one, so menus and
      // footers do not decide them. Pages without a <main>, and older crawls, use the whole page.
      const main = JSON.parse(row.signals_json ?? "null") as { main_word_count?: number | null; main_heading_levels?: number[] | null; prose?: Prose | null; links?: string[] } | null;
      const levels = main?.main_heading_levels?.length ? main.main_heading_levels : headings.map((h) => h.level);
      const skip = levels.some((level, i) => i > 0 && level - (levels[i - 1] ?? level) > 1) ? 1 : 0;
      // HTML-derived measurements apply to HTML pages only: a fetched text or PDF file has no headings or word count.
      const notHtml = (JSON.parse(row.errors_json ?? "[]") as { code: string }[]).some((e) => e.code === "NOT_HTML");
      const html = row.status === 200 && !notHtml;
      // A page whose static HTML has no text is usually rendered by JavaScript. Its text and heading checks would be wrong.
      // After rendering, an empty page really is empty and counts as thin content.
      const textEmpty = html && !row.word_count && row.rendered !== 1;
      const readable = html ? readability(main?.prose) : null;
      if (html) {
        htmlPages += 1;
        entityPages.push({ url: row.url, nodes, collectedAt: row.fetched_at });
        if (nodes.some((i) => i.type?.split(",").some((t) => ORGANIZATION_TYPES.includes(t)) && [i.item.sameAs].flat().some(Boolean))) sameAs = 1;
        if (comparableUrl(row.url) === home && main?.links) homeLinks = main.links;
      }
      const values: Record<string, number | null> = {
        robots_blocked: row.robots_allowed === null ? null : row.robots_allowed === 0 ? 1 : 0, // null: unknown
        http_error: row.status !== null && row.status >= 400 ? 1 : 0,
        word_count: html && !textEmpty ? main?.main_word_count || row.word_count : null,
        h1_count: html && !textEmpty ? h1 : null,
        heading_skip: html && !textEmpty ? skip : null,
        structured_items: html ? items.length : null,
        has_author: html && isArticlePage(nodes) ? (nodes.some((i) => "author" in i.item) ? 1 : 0) : null,
        has_date:
          html && isArticlePage(nodes)
            ? nodes.some((i) => "datePublished" in i.item || "dateModified" in i.item)
              ? 1
              : 0
            : null,
        static_text_empty: html ? (textEmpty ? 1 : 0) : null, // 1: no text in the static HTML, likely rendered by JavaScript
        has_faqpage: html ? (hasJsonLdType(nodes, "FAQPage") ? 1 : 0) : null,
        // Null without FAQPage markup.
        faq_questions: questions?.length ?? null,
        faq_incomplete: questions?.filter(isIncomplete).length ?? null,
        faq_short_answers: questions?.filter((q) => isShortAnswer(q.answer)).length ?? null,
        faq_shared_questions: questions ? (sharedByUrl.get(row.url) ?? 0) : null,
        missing_recommended_props: html ? missingRecommended(nodes) : null,
        jsonld_syntax_errors: html ? row.jsonld_syntax_errors : null,
        canonical_missing: html ? (row.canonical ? 0 : 1) : null,
        readability_flesch: readable?.formula === "flesch" ? readable.score : null,
        readability_atesman: readable?.formula === "atesman" ? readable.score : null,
      };
      for (const [metric, value] of Object.entries(values)) put(id(siteId, "crawl", metric, "page", row.url, runId), "page", row.url, metric, value, row.fetched_at);
    }
    // How many Organization / WebSite properties of a page disagree with another page.
    const conflicting = entityConflicts(entityPages).flatMap((c) => [...new Set(c.values.flatMap((v) => v.urls))]);
    for (const row of rows) {
      const count = conflicting.filter((url) => url === row.url).length;
      put(id(siteId, "crawl", "entity_conflict", "page", row.url, runId), "page", row.url, "entity_conflict", count || null, row.fetched_at);
    }
    const linked = (pattern: RegExp) => (homeLinks === null ? null : homeLinks.some((l) => pattern.test(pathOf(l))) ? 1 : 0);
    const site: Record<string, number | null> = {
      about_linked: linked(ABOUT_PATH),
      contact_linked: linked(CONTACT_PATH),
      organization_sameas: htmlPages > 0 ? sameAs : null,
    };
    const collectedAt = rows[0]?.fetched_at ?? "";
    for (const [metric, value] of Object.entries(site)) put(id(siteId, "crawl", metric, "site", origin, runId), "site", origin, metric, value, collectedAt);
  });
  return written;
}

const AccessSchema = z.object({
  data: z.object({
    siteRoot: z.string().url(),
    robots: z.enum(["readable", "unavailable"]),
    sampleSize: z.number().int().nonnegative(),
    agents: z.array(
      z.object({
        user_agent: z.string().min(1),
        allowed: z.number().int().nonnegative().nullable(),
        blocked: z.number().int().nonnegative().nullable(),
        blocked_urls: z.array(z.string()),
      }),
    ),
    llmsTxt: z.object({
      present: z.boolean().nullable(),
      valid: z.boolean().nullable(),
    }),
    // Absent in results from an older crawler, null when robots.txt could not be read.
    agentReadiness: z
      .object({
        contentSignals: z.array(z.string()).nullable(),
        llmsFullTxt: z.boolean().nullable(),
        markdownNegotiated: z.boolean().nullable(),
        markdownLink: z.string().nullable(),
        homeRead: z.boolean(),
        wellKnown: z.record(z.boolean().nullable()),
        notFoundStatus: z.number().int().nullable().optional(),
      })
      .nullable()
      .optional(),
  }),
});

export type AccessIngestResult = { observations: number; accessId: string };

// Input is the JSON result of crawl_check_access. The access check uses the same sampled URLs as the run.
export function ingestAccessReport(store: Store, siteId: string, json: string): AccessIngestResult {
  const parsed = AccessSchema.parse(JSON.parse(json));
  const d = parsed.data;
  assertNotAnotherSite(store, siteId, [d.siteRoot]);
  const accessId = id(siteId, "access", json);
  let written = 0;
  const put = (metric: string, entityId: string, value: number, dims: Record<string, unknown>) => {
    store.db
      .insert(observations)
      .values({
        id: id(siteId, "crawl", metric, "site", entityId, accessId, JSON.stringify(dims)),
        siteId,
        source: "crawl",
        entityType: "site",
        entityId,
        metric,
        value,
        unit: null,
        periodStart: null,
        periodEnd: null,
        collectedAt: new Date().toISOString(),
        freshness: "snapshot",
        dimensionsJson: JSON.stringify({ access_id: accessId, ...dims }),
        provenanceJson: JSON.stringify({ access_id: accessId, tool: "crawl_check_access" }),
      })
      .onConflictDoNothing({ target: observations.id })
      .run();
    written += 1;
  };

  withTransaction(store, () => {
    put("robots_readable", d.siteRoot, d.robots === "readable" ? 1 : 0, { sample_size: d.sampleSize });
    if (d.llmsTxt.valid !== null) put("llms_txt_valid", d.siteRoot, d.llmsTxt.valid ? 1 : 0, {});
    if (d.agentReadiness) put("agent_readiness", d.siteRoot, 1, d.agentReadiness);
    for (const agent of d.agents) {
      if (agent.blocked === null) continue; // robots unreadable: unknown, not recorded as a value
      put("ai_blocked_urls", d.siteRoot, agent.blocked, {
        user_agent: agent.user_agent,
        sample_size: d.sampleSize,
        blocked_urls: agent.blocked_urls,
      });
    }
  });
  return { observations: written, accessId };
}
