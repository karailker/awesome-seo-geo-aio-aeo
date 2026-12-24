// Tool handlers for Yandex Webmaster. Token from YANDEX_WEBMASTER_TOKEN. Each returns the ToolResult envelope.
import type { ToolResult } from "@karailker/awesome-seo-core";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { authHint, resolveDataOutput } from "@karailker/awesome-seo-core";
import { checkHostId, hostPath, inSearchSamples, userId, webmasterGet, WebmasterError } from "./webmaster.js";

export const WEBMASTER_TOKEN_VAR = "YANDEX_WEBMASTER_TOKEN";
type Env = NodeJS.ProcessEnv;

function ok<T>(data: T, warnings: string[] = []): ToolResult<T> {
  return { ok: true, data, source: "yandex_webmaster", collectedAt: new Date().toISOString(), warnings, errors: [] };
}
function fail(err: unknown): ToolResult<never> {
  const e = err instanceof WebmasterError ? err : new WebmasterError("UPSTREAM_ERROR", "Unexpected error", false);
  return { ok: false, source: "yandex_webmaster", collectedAt: new Date().toISOString(), warnings: [], errors: [{ code: e.code, message: e.message, retryable: e.retryable }] };
}
function token(env: Env): string {
  const t = env[WEBMASTER_TOKEN_VAR];
  if (!t) throw new WebmasterError("AUTH_MISSING", `${WEBMASTER_TOKEN_VAR} is not set. ${authHint("yandex")}`, false);
  return t;
}

// Unverified hosts can return data, but it may be partial. Say so every time.
const VERIFY_NOTE = "Host ownership is not verified in Yandex Webmaster: data may be partial or empty.";

// Ownership comes from the host list: the API returns `verified` as a boolean per host. A host that is not
// listed, or a failed lookup, keeps the note (the conservative answer).
async function ownershipWarnings(fetchImpl: typeof fetch, t: string, uid: number, hostId: string): Promise<string[]> {
  try {
    const body = (await webmasterGet(fetchImpl, t, `/user/${uid}/hosts`)) as { hosts?: { host_id: string; verified?: boolean }[] };
    const host = (body.hosts ?? []).find((h) => h.host_id === hostId);
    return host?.verified === true ? [] : [VERIFY_NOTE];
  } catch {
    return [VERIFY_NOTE];
  }
}

export async function listHosts(env: Env = process.env, fetchImpl: typeof fetch = fetch) {
  try {
    const t = token(env);
    const uid = await userId(fetchImpl, t);
    const body = (await webmasterGet(fetchImpl, t, `/user/${uid}/hosts`)) as { hosts?: { host_id: string; ascii_host_url: string; verified?: boolean }[] };
    return ok((body.hosts ?? []).map((h) => ({ hostId: h.host_id, url: h.ascii_host_url, verified: h.verified === true })));
  } catch (err) {
    return fail(err);
  }
}

export async function hostSummary(input: { host_id: string }, env: Env = process.env, fetchImpl: typeof fetch = fetch) {
  try {
    checkHostId(input.host_id);
    const t = token(env);
    const uid = await userId(fetchImpl, t);
    const body = (await webmasterGet(fetchImpl, t, `${hostPath(uid, input.host_id)}/summary`)) as Record<string, unknown>;
    return ok(body, await ownershipWarnings(fetchImpl, t, uid, input.host_id));
  } catch (err) {
    return fail(err);
  }
}

export async function searchQueries(input: { host_id: string; limit: number }, env: Env = process.env, fetchImpl: typeof fetch = fetch) {
  try {
    checkHostId(input.host_id);
    const t = token(env);
    const uid = await userId(fetchImpl, t);
    const q = new URLSearchParams({ order_by: "TOTAL_SHOWS", query_indicator: "TOTAL_SHOWS", offset: "0", limit: String(input.limit) });
    const body = (await webmasterGet(fetchImpl, t, `${hostPath(uid, input.host_id)}/search-queries/popular?${q}`)) as {
      count?: number;
      queries?: { query_text: string; indicators: Record<string, number> }[];
    };
    return ok({ count: body.count ?? 0, queries: (body.queries ?? []).map((x) => ({ query: x.query_text, indicators: x.indicators })) }, await ownershipWarnings(fetchImpl, t, uid, input.host_id));
  } catch (err) {
    return fail(err);
  }
}

export async function indexing(input: { host_id: string }, env: Env = process.env, fetchImpl: typeof fetch = fetch) {
  try {
    checkHostId(input.host_id);
    const t = token(env);
    const uid = await userId(fetchImpl, t);
    const base = hostPath(uid, input.host_id);
    const history = (await webmasterGet(fetchImpl, t, `${base}/search-urls/in-search/history`)) as { history?: { date: string; value: number }[] };
    const sitemaps = (await webmasterGet(fetchImpl, t, `${base}/sitemaps`)) as { sitemaps?: { sitemap_url: string; errors_count?: number }[] };
    const quota = (await webmasterGet(fetchImpl, t, `${base}/recrawl/quota`)) as { daily_quota?: number; quota_remainder?: number };
    return ok(
      {
        inSearchHistory: history.history ?? [],
        sitemaps: (sitemaps.sitemaps ?? []).map((s) => ({ url: s.sitemap_url, errors: s.errors_count ?? 0 })),
        recrawlQuota: { daily: quota.daily_quota ?? null, remainder: quota.quota_remainder ?? null },
      },
      await ownershipWarnings(fetchImpl, t, uid, input.host_id),
    );
  } catch (err) {
    return fail(err);
  }
}

// URLs Yandex shows in search for the host. Optional JSONL output for core ingest: one line per URL,
// period = the collection date (a snapshot, not a range).
export async function inSearchUrls(input: { host_id: string; output_path?: string }, env: Env = process.env, fetchImpl: typeof fetch = fetch) {
  try {
    checkHostId(input.host_id);
    const t = token(env);
    const uid = await userId(fetchImpl, t);
    const samples = await inSearchSamples(fetchImpl, t, uid, input.host_id);
    const collectedAt = new Date().toISOString();
    const day = collectedAt.slice(0, 10);
    let outputPath: string | null = null;
    if (input.output_path) {
      outputPath = resolveDataOutput(input.output_path, ".jsonl", env);
      const runId = `${collectedAt.replace(/[-:.]/g, "")}-${randomUUID().slice(0, 4)}`;
      const lines = samples.map((x) =>
        JSON.stringify({ run_id: runId, collected_at: collectedAt, host_id: input.host_id, period_start: day, period_end: day, dimensions: { url: x.url, last_access: x.lastAccess }, metrics: { in_search: 1 } }),
      );
      mkdirSync(dirname(outputPath), { recursive: true });
      writeFileSync(outputPath, lines.map((l) => `${l}\n`).join(""), "utf8");
    }
    return ok({ hostId: input.host_id, count: samples.length, samples, outputPath }, await ownershipWarnings(fetchImpl, t, uid, input.host_id));
  } catch (err) {
    return fail(err);
  }
}

// Write (P10). Runs only after the approval gate passed.
export async function addSitemap(input: { host_id: string; sitemap_url: string }, env: Env = process.env, fetchImpl: typeof fetch = fetch) {
  const startedAt = new Date().toISOString();
  try {
    checkHostId(input.host_id);
    if (!/^https?:\/\//.test(input.sitemap_url)) throw new WebmasterError("INVALID_INPUT", "sitemap_url must be an http(s) URL", false);
    const t = token(env);
    const uid = await userId(fetchImpl, t);
    const { webmasterPost } = await import("./webmaster.js");
    const startedAt = new Date().toISOString();
    await webmasterPost(fetchImpl, t, `${hostPath(uid, input.host_id)}/sitemaps`, { url: input.sitemap_url });
    const finishedAt = new Date().toISOString();
    return ok({ hostId: input.host_id, sitemapUrl: input.sitemap_url, submitted: true, startedAt, finishedAt }, [...(await ownershipWarnings(fetchImpl, t, uid, input.host_id)), "Verify with yandex_webmaster_indexing (sitemaps)."]);
  } catch (err) {
    return { ...fail(err), startedAt, finishedAt: new Date().toISOString() };
  }
}
