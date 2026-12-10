// Fix kit (`awesome-seo fixes`): paste-ready CSV files built only from measured crawl facts. No value is invented:
// proposed titles and descriptions are empty, a redirect target is filled only when exactly one crawled page matches
// by URL slug, and `confirmed` is always empty. Every proposal needs a human.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import type { Store } from "./db/store.js";
import { normalizeUrl } from "./domain.js";
import { isNoindexRow } from "./indexability.js";
import { linkGraph } from "./links.js";
import { DESCRIPTION_MAX, TITLE_MAX, is200, isUnchecked, parseArray, pointsElsewhere, rowsFor, sitemapProblems, type Row } from "./report/technical-audit.js";

export type FixFile = { name: string; content: string; rows: number };

// Text from a crawled site is untrusted: a cell that a spreadsheet would run as a formula gets a leading apostrophe.
const cell = (v: string | number | null | undefined): string => {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
const csv = (header: string[], rows: (string | number | null | undefined)[][]): string => `${[header, ...rows].map((r) => r.map(cell).join(",")).join("\n")}\n`;

const slugOf = (url: string): string => {
  const parts = new URL(url).pathname.split("/").filter(Boolean);
  try {
    return decodeURIComponent(parts.at(-1) ?? "").toLowerCase();
  } catch {
    return (parts.at(-1) ?? "").toLowerCase();
  }
};

// Page URL -> summed impressions from Search Console JSONL (google_gsc_search_analytics with the page dimension).
function impressionsByPage(texts: string[]): Map<string, number> {
  const sums = new Map<string, number>();
  for (const text of texts) {
    for (const raw of text.split("\n")) {
      try {
        const row = JSON.parse(raw) as { dimensions?: { page?: unknown }; impressions?: unknown };
        if (typeof row.dimensions?.page !== "string" || typeof row.impressions !== "number") continue;
        const url = normalizeUrl(row.dimensions.page);
        sums.set(url, (sums.get(url) ?? 0) + row.impressions);
      } catch {
        /* not a page row */
      }
    }
  }
  return sums;
}

export type FixKitInput = { siteId: string; origin: string; runIds: string[]; gsc?: string[] };

export function buildFixKit(store: Store, input: FixKitInput): FixFile[] {
  const rows = rowsFor(store, input.runIds);
  const checked = rows.filter((r) => !isUnchecked(r));
  const ok = rows.filter(is200);
  // judged once per page, as in the technical audit; noindex pages need no snippet
  const own = ok.filter((r) => parseArray<unknown>(r.redirect).length === 0 && !pointsElsewhere(r) && !isNoindexRow(r.signals));

  const count = (key: (r: Row) => string | null) => {
    const m = new Map<string, number>();
    for (const r of own) {
      const k = key(r);
      if (k) m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  };
  const titleCount = count((r) => r.title);
  const descriptionCount = count((r) => r.description);
  const metadata = own.flatMap((r) => {
    const judgeDescription = r.signals !== null; // as the audit: description is judged for pages crawled with signals
    const issues = [
      !r.title ? "missing title" : "",
      (r.title?.length ?? 0) > TITLE_MAX ? `title over ${TITLE_MAX} characters` : "",
      r.title && (titleCount.get(r.title) ?? 0) > 1 ? `duplicate title (${titleCount.get(r.title)} pages)` : "",
      judgeDescription && !r.description ? "missing description" : "",
      judgeDescription && (r.description?.length ?? 0) > DESCRIPTION_MAX ? `description over ${DESCRIPTION_MAX} characters` : "",
      judgeDescription && r.description && (descriptionCount.get(r.description) ?? 0) > 1 ? `duplicate description (${descriptionCount.get(r.description)} pages)` : "",
    ].filter(Boolean);
    return issues.length > 0 ? [[r.url, issues.join("; "), r.title, r.description, r.title?.length ?? 0, r.description?.length ?? 0, "", "", r.id]] : [];
  });

  const graph = linkGraph(checked, input.origin);
  const linkedFrom = new Map(graph.broken.map((b) => [b.row.id, b.from]));
  const impressions = input.gsc ? impressionsByPage(input.gsc) : null;
  const gone = checked.filter((r) => r.status === 404 || r.status === 410);
  const redirects = gone.map((r) => {
    const slug = slugOf(r.url);
    const sameSlug = slug ? own.filter((c) => slugOf(c.url) === slug) : [];
    const prefixed = slug ? own.filter((c) => slugOf(c.url).startsWith(`${slug}-`)) : [];
    const [pool, rule] = sameSlug.length > 0 ? [sameSlug, "same slug"] : [prefixed, "slug prefix"];
    const candidate = pool.length === 1 ? pool[0] : undefined;
    const from = linkedFrom.get(r.id) ?? [];
    return [r.url, r.status, from.length, [...new Set(from)].slice(0, 5).join(" | "), impressions ? (impressions.get(r.url) ?? 0) : "", candidate?.url ?? "", candidate ? rule : "", "", r.id];
  });

  const sitemapRows = sitemapProblems(checked.filter((r) => r.source === "sitemap")).map((p) => {
    const r = checked.find((x) => x.id === p.rowId) as Row;
    return [p.url, p.detail, r.status, r.finalUrl === r.url ? "" : r.finalUrl, r.canonical, p.rowId];
  });

  const broken = graph.broken.flatMap((b) => [...new Set(b.from)].map((from) => [b.row.url, b.row.status, from, b.row.id]));

  const files: FixFile[] = [
    { name: "metadata.csv", rows: metadata.length, content: csv(["url", "issue", "current_title", "current_description", "title_length", "description_length", "proposed_title", "proposed_description", "row_id"], metadata) },
    { name: "redirects.csv", rows: redirects.length, content: csv(["url", "status", "linked_from_count", "linked_from", "gsc_impressions", "candidate_target", "candidate_rule", "confirmed", "row_id"], redirects) },
    { name: "sitemap-problems.csv", rows: sitemapRows.length, content: csv(["url", "problem", "status", "final_url", "canonical", "row_id"], sitemapRows) },
    { name: "broken-links.csv", rows: broken.length, content: csv(["broken_url", "status", "linked_from", "row_id"], broken) },
  ];
  files.push({ name: "README.md", rows: 0, content: readme(input, files, impressions !== null) });
  return files;
}

function readme(input: FixKitInput, files: FixFile[], hasGsc: boolean): string {
  const n = (name: string) => files.find((f) => f.name === name)?.rows ?? 0;
  return `# Fix kit for ${input.origin}

Built from crawl run${input.runIds.length > 1 ? "s" : ""} ${input.runIds.join(", ")}. Every value is a measured fact from the crawl. Nothing was invented: where a value needs a person, the column is empty. Check each row before you use it; nothing here is applied to the site.

| File | Rows | Content |
|---|---|---|
| metadata.csv | ${n("metadata.csv")} | Pages (200, not redirected, own canonical, not noindex) with a missing, over-long (title over ${TITLE_MAX}, description over ${DESCRIPTION_MAX} characters, project-defined) or duplicated title or description. \`proposed_title\` and \`proposed_description\` are empty: write them yourself. |
| redirects.csv | ${n("redirects.csv")} | URLs that returned 404 or 410, with up to 5 linking pages${hasGsc ? " and their Search Console impressions (summed over the rows of the given files)" : " (no Search Console file was given, so the impressions column is empty)"}. \`candidate_target\` is filled only when exactly one crawled 200 page has the same last path segment, or, if none has, exactly one has a segment that starts with it followed by "-". It is a suggestion, not a decision: confirm it, then put the same URL (or another) in \`confirmed\`. An empty candidate means no unique match. |
| sitemap-problems.csv | ${n("sitemap-problems.csv")} | Sitemap URLs that are noindex, redirected, return 4xx or 5xx, or whose canonical points elsewhere. Remove them from the sitemap or fix the page. |
| broken-links.csv | ${n("broken-links.csv")} | Internal link targets that returned an error, one row per linking page. Update or remove the link. |

\`row_id\` is the crawl result row that holds the evidence. Cells that start with \`=\`, \`+\`, \`-\` or \`@\` carry a leading apostrophe so a spreadsheet does not run them as formulas. Pages that were not checked (rate limited or not requested) are left out, so a short list is not proof that the rest is fine.
`;
}

// Writes the kit under outDir only. A relative directory must stay inside cwd; an absolute one elsewhere must be new or
// empty. An existing kit file is never replaced unless force is set.
export function writeFixKit(outDir: string, files: FixFile[], opts: { force?: boolean; cwd?: string } = {}): string {
  const cwd = opts.cwd ?? process.cwd();
  const dir = resolve(cwd, outDir);
  const rel = relative(cwd, dir);
  const inside = rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
  if (!inside) {
    if (!isAbsolute(outDir)) throw new Error(`--out ${outDir} is outside the working directory. Use a path inside it, or an absolute path to a new or empty directory.`);
    if (existsSync(dir) && readdirSync(dir).length > 0) throw new Error(`--out ${dir} is outside the working directory and not empty. Use a new or empty directory.`);
  }
  const clash = files.filter((f) => existsSync(join(dir, f.name))).map((f) => f.name);
  if (clash.length > 0 && !opts.force) throw new Error(`Not overwriting ${clash.join(", ")} in ${dir}. Remove them or pass --force.`);
  mkdirSync(dir, { recursive: true });
  for (const f of files) writeFileSync(join(dir, f.name), f.content, "utf8");
  return dir;
}
