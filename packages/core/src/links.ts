// Internal link graph of one or more crawl runs, built from the links each page recorded (signals.links).
// Orphans and depth are only judged when every link target was crawled; otherwise an unseen page could link anywhere.
import type { Store } from "./db/store.js";
import { normalizeUrl } from "./domain.js";

export type LinkRow = { id: string; url: string; status: number | null; finalUrl: string | null; signals: string | null };

const MAX_DEPTH = 3; // project-defined: deeper pages are listed

const norm = (url: string): string | null => {
  try {
    return normalizeUrl(url);
  } catch {
    return null;
  }
};

const linksOf = (row: LinkRow): string[] | null => {
  const links = row.signals ? (JSON.parse(row.signals) as { links?: string[] }).links : undefined;
  return links ? links.flatMap((l) => norm(l) ?? []) : null;
};

export function linkGraph(rows: LinkRow[], origin: string) {
  const byUrl = new Map(rows.map((r) => [r.url, r]));
  // A redirected URL stands for its final URL.
  const resolve = (url: string): string => {
    const final = norm(byUrl.get(url)?.finalUrl ?? "");
    return final ?? url;
  };
  const out = new Map<string, Set<string>>();
  const targets = new Map<string, string[]>(); // raw link target -> pages that link to it
  for (const row of rows) {
    const links = linksOf(row);
    if (!links) continue;
    const from = resolve(row.url);
    out.set(from, new Set([...(out.get(from) ?? []), ...links.map(resolve)]));
    for (const l of links) if (l !== row.url) targets.set(l, [...(targets.get(l) ?? []), row.url]);
  }

  const uncrawled = [...targets.keys()].filter((t) => !byUrl.has(t) && !byUrl.has(resolve(t))).sort();
  const broken = [...targets.entries()].flatMap(([target, from]) => {
    const row = byUrl.get(target);
    return row?.status && row.status >= 400 ? [{ row, from }] : [];
  });

  const home = resolve(norm(`${origin}/`) ?? origin);
  const judged = out.has(home) && uncrawled.length === 0;
  const depth = new Map([[home, 0]]);
  for (const queue = [home]; queue.length > 0; ) {
    const url = queue.shift() as string;
    for (const next of out.get(url) ?? []) {
      if (depth.has(next)) continue;
      depth.set(next, (depth.get(url) as number) + 1);
      queue.push(next);
    }
  }
  const linked = new Set([...out.entries()].flatMap(([from, to]) => [...to].filter((t) => t !== from)));
  // distinct crawled pages that link to a page (a redirected URL counts as its final URL); only meaningful when `judged`
  const inlinks = new Map<string, number>();
  for (const [from, to] of out) for (const t of to) if (t !== from) inlinks.set(t, (inlinks.get(t) ?? 0) + 1);
  const inlinkCount = (url: string): number => inlinks.get(resolve(url)) ?? 0;
  // one row per destination page: the pages that answered 200 under their own URL
  const pages = judged ? rows.filter((r) => r.status === 200 && out.has(r.url) && resolve(r.url) === r.url) : [];
  return {
    sources: rows.filter((r) => linksOf(r) !== null).length,
    uncrawled,
    broken,
    judged,
    inlinkCount,
    orphans: pages.filter((r) => r.url !== home && !linked.has(r.url)),
    deep: pages.flatMap((r) => ((depth.get(r.url) ?? 0) > MAX_DEPTH ? [{ row: r, clicks: depth.get(r.url) as number }] : [])),
  };
}

// Internal link targets that none of the given runs fetched: input for a follow-up crawl.
export function uncrawledLinks(store: Store, siteId: string, runIds: string[]): string[] {
  const marks = runIds.map(() => "?").join(",");
  const rows = store.sqlite
    .prepare(
      `SELECT r.id AS id, p.url AS url, r.status AS status, r.final_url AS finalUrl, r.signals_json AS signals
       FROM crawl_results r JOIN pages p ON p.id = r.page_id WHERE p.site_id = ? AND r.run_id IN (${marks})`,
    )
    .all(siteId, ...runIds) as LinkRow[];
  const origin = rows[0] ? new URL(rows[0].url).origin : "";
  return linkGraph(rows, origin).uncrawled;
}
