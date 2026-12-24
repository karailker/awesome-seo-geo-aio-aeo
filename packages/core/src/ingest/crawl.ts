// Ingests crawl_fetch_pages JSONL into crawl_runs and crawl_results (ROADMAP P4).
// One transaction per run. A run_id that is already stored only gains what is new (a resumed crawl): URLs it did
// not hold, and rows that were rate limited or not requested. So re-running is safe.
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { crawlResults, crawlRuns } from "../db/schema.js";
import { assertNotAnotherSite, upsertPage, withTransaction, type Store } from "../db/store.js";
import { normalizeUrl } from "../domain.js";
import { parseJsonl } from "./jsonl.js";

const INFORMATIONAL_CODES = ["NOT_HTML"];
const UNFINISHED_CODES = ["RATE_LIMITED", "NOT_REQUESTED"]; // same list as the crawler's resume

const CrawlLineSchema = z.object({
  run_id: z.string().min(1),
  url: z.string().url(),
  fetched_at: z.string().min(1),
  status: z.number().int().nullable(),
  final_url: z.string().nullable(),
  redirect_chain: z.array(z.unknown()),
  content_type: z.string().nullable(),
  title: z.string().nullable(),
  meta_description: z.string().nullable(),
  canonical: z.string().nullable(),
  lang: z.string().nullable(),
  hreflang: z.array(z.unknown()),
  headings: z.array(z.unknown()),
  word_count: z.number().int().nonnegative().nullable(),
  content_hash: z.string().nullable(),
  structured_data: z.array(z.unknown()),
  robots_allowed: z.boolean().nullable(),
  raw_html_path: z.string().nullable(),
  jsonld_syntax_errors: z.number().int().nonnegative().nullable().optional(),
  rendered: z.boolean().optional(), // absent in runs from before the field existed
  signals: z.record(z.unknown()).nullable().optional(), // absent in runs from before the field existed
  errors: z.array(z.object({ code: z.string(), message: z.string(), retryable: z.boolean() })),
});
type CrawlLine = z.infer<typeof CrawlLineSchema>;

export type CrawlIngestResult = {
  runId: string | null;
  alreadyIngested: boolean;
  lines: number;
  ingested: number;
  skipped: number;
  errors: string[];
};

const json = (value: unknown) => JSON.stringify(value);

export function ingestCrawlJsonl(store: Store, siteId: string, jsonl: string, jsonlPath: string | null): CrawlIngestResult {
  const { lines, rows, skipped, errors } = parseJsonl(jsonl, CrawlLineSchema);
  const runId = rows[0]?.run_id ?? null;
  const base = { runId, lines, ingested: 0, skipped, errors };
  if (runId === null) return { ...base, alreadyIngested: false };
  assertNotAnotherSite(store, siteId, rows.map((r) => r.url));

  const existing = store.sqlite.prepare("SELECT 1 FROM crawl_runs WHERE id = ?").get(runId);
  if (existing !== undefined) {
    const added = addResumed(store, siteId, runId, rows);
    return { ...base, ingested: added, alreadyIngested: added === 0 };
  }

  const fetchedTimes = rows.map((r) => r.fetched_at).sort();
  // NOT_HTML is informational: the URL was fetched, so it does not make the run partial.
  const status = rows.some((r) => r.errors.some((e) => !INFORMATIONAL_CODES.includes(e.code))) ? "partial" : "completed";

  withTransaction(store, () => {
    store.db
      .insert(crawlRuns)
      .values({
        id: runId,
        siteId,
        startedAt: fetchedTimes[0] ?? new Date(0).toISOString(),
        finishedAt: fetchedTimes[fetchedTimes.length - 1] ?? new Date(0).toISOString(),
        urlCount: rows.length,
        status,
        jsonlPath,
      })
      .run();

    for (const row of rows) {
      const url = normalizeUrl(row.url);
      const page = pageFor(store, siteId, url, row.fetched_at);
      store.db.insert(crawlResults).values(toResult(row, runId, page)).run();
    }
  });

  return { ...base, ingested: rows.length, alreadyIngested: false };
}

function addResumed(store: Store, siteId: string, runId: string, rows: CrawlLine[]): number {
  const stored = new Map(
    (store.sqlite
      .prepare("SELECT p.url AS url, r.id AS id, r.errors_json AS errors FROM crawl_results r JOIN pages p ON p.id = r.page_id WHERE r.run_id = ?")
      .all(runId) as { url: string; id: string; errors: string | null }[]).map((r) => [r.url, r]),
  );
  const unfinished = (errors: { code: string }[]) => errors.some((e) => UNFINISHED_CODES.includes(e.code));
  let added = 0;
  withTransaction(store, () => {
    for (const row of rows) {
      const url = normalizeUrl(row.url);
      const old = stored.get(url);
      if (old && (unfinished(row.errors) || !unfinished(JSON.parse(old.errors ?? "[]")))) continue;
      const result = toResult(row, runId, pageFor(store, siteId, url, row.fetched_at));
      if (old) store.db.update(crawlResults).set({ ...result, id: old.id }).where(eq(crawlResults.id, old.id)).run();
      else store.db.insert(crawlResults).values(result).run();
      added++;
    }
    if (added === 0) return;
    const all = store.sqlite.prepare("SELECT fetched_at AS at, errors_json AS errors FROM crawl_results WHERE run_id = ?").all(runId) as {
      at: string; errors: string | null;
    }[];
    const failed = all.some((r) => (JSON.parse(r.errors ?? "[]") as { code: string }[]).some((e) => !INFORMATIONAL_CODES.includes(e.code)));
    store.db
      .update(crawlRuns)
      .set({ urlCount: all.length, status: failed ? "partial" : "completed", finishedAt: all.map((r) => r.at).sort().at(-1) as string })
      .where(eq(crawlRuns.id, runId))
      .run();
  });
  return added;
}

// Existing pages keep their source and lastmod (the sitemap owns lastmod); crawl only bumps lastSeenAt.
function pageFor(store: Store, siteId: string, url: string, fetchedAt: string): string {
  const existing = store.sqlite.prepare("SELECT id FROM pages WHERE site_id = ? AND url = ?").get(siteId, url) as
    | { id: string }
    | undefined;
  if (existing) {
    store.sqlite.prepare("UPDATE pages SET last_seen_at = ? WHERE id = ?").run(fetchedAt, existing.id);
    return existing.id;
  }
  const id = randomUUID();
  upsertPage(store, { id, siteId, url, source: "crawl", lastmod: null, firstSeenAt: fetchedAt, lastSeenAt: fetchedAt });
  return id;
}

function toResult(row: CrawlLine, runId: string, pageId: string) {
  return {
    id: randomUUID(),
    runId,
    pageId,
    fetchedAt: row.fetched_at,
    status: row.status,
    finalUrl: row.final_url,
    redirectChainJson: json(row.redirect_chain),
    title: row.title,
    metaDescription: row.meta_description,
    canonical: row.canonical,
    lang: row.lang,
    hreflangJson: json(row.hreflang),
    headingsJson: json(row.headings),
    wordCount: row.word_count,
    contentHash: row.content_hash,
    robotsAllowed: row.robots_allowed === null ? null : row.robots_allowed ? 1 : 0,
    structuredDataJson: json(row.structured_data),
    rawHtmlPath: row.raw_html_path,
    jsonldSyntaxErrors: row.jsonld_syntax_errors ?? null,
    rendered: row.rendered === undefined ? null : row.rendered ? 1 : 0,
    signalsJson: row.signals ? json(row.signals) : null,
    errorsJson: json(row.errors),
  };
}
