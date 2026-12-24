// Links from other sites: what Bing Webmaster lists (bing_inbound_links) and the domain's place in the Common Crawl
// web graph (crawl_common_crawl_rank). Both are partial views and are reported as facts, never as findings.
import { createHash } from "node:crypto";
import { z } from "zod";
import { observations } from "./db/schema.js";
import type { Store } from "./db/store.js";

const LISTED = 10;

const BingSchema = z.object({
  collected_at: z.string(),
  site: z.string(),
  total_pages: z.number().int(),
  targets: z.array(z.object({ url: z.string(), count: z.number(), sources: z.array(z.object({ url: z.string(), anchor: z.string() })).nullable() })),
});
const RankSchema = z.object({
  collectedAt: z.string(),
  data: z.object({
    domain: z.string(), release: z.string(), found: z.boolean().nullable(), harmonicRank: z.number().nullable(), pageRankRank: z.number().nullable(),
    hosts: z.number().nullable(), lastRankRead: z.number(), complete: z.boolean(),
  }),
});

function put(store: Store, siteId: string, source: "bing" | "crawl", metric: string, value: number, collectedAt: string, data: unknown, tool: string): void {
  const dimensionsJson = JSON.stringify(data);
  store.db
    .insert(observations)
    .values({
      id: createHash("sha256").update(`${siteId}\n${metric}\n${collectedAt}\n${dimensionsJson}`).digest("hex"), siteId, source, entityType: "site",
      entityId: siteId, metric, value, unit: null, periodStart: null, periodEnd: null, collectedAt, freshness: "snapshot",
      dimensionsJson, provenanceJson: JSON.stringify({ tool }),
    })
    .onConflictDoNothing({ target: observations.id })
    .run();
}

export function ingestBingLinks(store: Store, siteId: string, jsonl: string): void {
  for (const line of jsonl.split("\n").filter((l) => l.trim())) {
    const data = BingSchema.parse(JSON.parse(line));
    put(store, siteId, "bing", "inbound_links", data.targets.reduce((n, t) => n + t.count, 0), data.collected_at, data, "bing_inbound_links");
  }
}

export function ingestCommonCrawlRank(store: Store, siteId: string, json: string): void {
  const { collectedAt, data } = RankSchema.parse(JSON.parse(json));
  put(store, siteId, "crawl", "common_crawl_rank", data.harmonicRank ?? 0, collectedAt, data, "crawl_common_crawl_rank");
}

const latest = (store: Store, siteId: string, metric: string) =>
  store.sqlite
    .prepare("SELECT id, dimensions_json AS data, collected_at AS at FROM observations WHERE site_id = ? AND metric = ? ORDER BY collected_at DESC LIMIT 1")
    .get(siteId, metric) as { id: string; data: string; at: string } | undefined;

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};
const n = (v: number) => v.toLocaleString("en-US");

export function inboundLinkLines(store: Store, siteId: string, origin: string): string[] {
  const lines = ["- Partial views of the web: a link missing here can still exist."];
  const bing = latest(store, siteId, "inbound_links");
  if (!bing) lines.push("- Bing inbound links: not checked.");
  else {
    const d = BingSchema.parse(JSON.parse(bing.data));
    const own = hostOf(origin);
    const others = new Set(d.targets.flatMap((t) => (t.sources ?? []).map((s) => hostOf(s.url))).filter((h) => h && h !== own));
    lines.push(`- Bing Webmaster on ${bing.at.slice(0, 10)}: ${d.targets.length} linked page(s), ${n(d.targets.reduce((sum, t) => sum + t.count, 0))} link(s); ${others.size} other site(s) in the sources read [observation ${bing.id}].`);
    if (d.total_pages > 1) lines.push(`- Only result page 1 of ${d.total_pages} was read: there are more linked pages.`);
    for (const t of [...d.targets].sort((a, b) => b.count - a.count).slice(0, LISTED)) {
      const anchors = new Map<string, string>(); // first wording wins, case aside
      for (const s of t.sources ?? []) if (s.anchor && hostOf(s.url) !== own && !anchors.has(s.anchor.toLowerCase())) anchors.set(s.anchor.toLowerCase(), s.anchor);
      lines.push(`- ${t.url} — ${n(t.count)} link(s)${anchors.size > 0 ? `; anchor texts: ${[...anchors.values()].slice(0, 5).map((a) => `"${a}"`).join(", ")}` : ""}`);
    }
  }
  const rank = latest(store, siteId, "common_crawl_rank");
  if (!rank) lines.push("- Common Crawl rank: not checked (opt-in).");
  else {
    const { data: d } = RankSchema.parse({ collectedAt: rank.at, data: JSON.parse(rank.data) });
    const where = d.found
      ? `harmonic centrality position ${n(d.harmonicRank as number)}, PageRank position ${n(d.pageRankRank as number)}`
      : d.found === false
        ? "not in the graph"
        : `not among the first ${n(d.lastRankRead)} ranks read, so it ranks lower or is absent`;
    lines.push(`- Common Crawl web graph, ${d.domain}: ${where} (release ${d.release}; not a search engine ranking factor) [observation ${rank.id}].`);
  }
  return lines;
}
