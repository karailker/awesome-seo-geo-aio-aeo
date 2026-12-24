// Query clusters from token overlap, and clusters whose clicks several pages share (cannibalisation).
// All thresholds are project-defined, not ranking factors.
import { comparableUrl } from "../domain.js";
import { isBranded } from "./content.js";

export const SIMILARITY = 0.6; // Jaccard over stems
export const CLUSTER_MIN_CLICKS = 10;
export const PAGE_SHARE = 0.2;

// Question and filler words in Turkish and English: "yergi nedir" and "yergi ne demek" ask the same thing.
const STOP = new Set("ne nedir demek nasıl mi mı mu mü ve ile için bir the a an of to and or what is are how for in on".split(" "));
// Turkish adds endings to the word, so the first five letters carry the stem well enough (F5 stemming).
const STEM_LENGTH = 5;

export function stems(query: string): Set<string> {
  const words = query.replace(/İ/g, "i").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w && !STOP.has(w));
  return new Set(words.map((w) => (w.length > 3 ? w.replace(/s$/, "") : w).slice(0, STEM_LENGTH)));
}

const jaccard = (a: Set<string>, b: Set<string>): number => {
  const shared = [...a].filter((x) => b.has(x)).length;
  return shared / (a.size + b.size - shared);
};

// Greedy, most seen query first: a query joins the first cluster whose head it resembles.
export function clusterQueries(queries: { query: string; impressions: number }[]): string[][] {
  const clusters: { head: Set<string>; members: string[] }[] = [];
  const byStem = new Map<string, number[]>(); // only clusters sharing a stem can be similar
  for (const { query } of [...queries].sort((a, b) => b.impressions - a.impressions || a.query.localeCompare(b.query))) {
    const own = stems(query);
    const candidates = [...new Set([...own].flatMap((s) => byStem.get(s) ?? []))].sort((a, b) => a - b);
    const found = candidates.find((i) => jaccard(own, clusters[i]!.head) >= SIMILARITY);
    if (found !== undefined) {
      clusters[found]!.members.push(query);
      continue;
    }
    for (const s of own) byStem.set(s, [...(byStem.get(s) ?? []), clusters.length]);
    clusters.push({ head: own, members: [query] });
  }
  return clusters.map((c) => c.members);
}

export type PageQueryRow = { query: string; page: string; clicks: number; impressions: number };
export type Shared = { head: string; queries: string[]; clicks: number; pages: { page: string; clicks: number }[] };

export function cannibalisation(rows: PageQueryRow[], brandTerms: string[]): Shared[] {
  const byQuery = new Map<string, PageQueryRow[]>();
  for (const r of rows) if (!isBranded(r.query, brandTerms)) byQuery.set(r.query, [...(byQuery.get(r.query) ?? []), r]);
  const clusters = clusterQueries([...byQuery].map(([query, list]) => ({ query, impressions: list.reduce((n, r) => n + r.impressions, 0) })));
  const found: Shared[] = [];
  for (const queries of clusters) {
    const pages = new Map<string, number>();
    for (const r of queries.flatMap((q) => byQuery.get(q)!)) pages.set(comparableUrl(r.page), (pages.get(comparableUrl(r.page)) ?? 0) + r.clicks);
    const clicks = [...pages.values()].reduce((a, b) => a + b, 0);
    const sharing = [...pages].filter(([, n]) => n >= clicks * PAGE_SHARE).map(([page, n]) => ({ page, clicks: n }));
    if (clicks >= CLUSTER_MIN_CLICKS && sharing.length > 1) found.push({ head: queries[0]!, queries, clicks, pages: sharing.sort((a, b) => b.clicks - a.clicks) });
  }
  return found.sort((a, b) => b.clicks - a.clicks);
}
