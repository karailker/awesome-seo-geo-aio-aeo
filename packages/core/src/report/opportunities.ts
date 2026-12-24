// Opportunities section of the SEO audit: which pages and queries to look at first (docs/SCORING.md, "Opportunities").
// A page or query is compared only with the site's own rows at the same position and period. Project-defined, not a
// ranking factor and not a forecast.
import type { Finding } from "../analysis/evidence.js";
import { median } from "./template-groups.js";

export const GAP_MIN_ROWS = 10; // rows a position needs before its median is used
export const GAP_NOISE = 2; // a gap counts from this many square roots of the usual clicks (the spread of a count)
const SHOWN = 10;

export type SearchRow = { key: string; clicks: number; impressions: number; position: number; ids: string[] };
export type ScoredRow = SearchRow & { band: number; rows: number; rate: number | null; gap: number | null };

const clickRate = (r: SearchRow) => r.clicks / r.impressions;

// rate: median click rate of the rows at the same rounded position; gap: clicks missing against it. Null when too few rows.
export function clickGaps(all: SearchRow[], minImpressions: number): ScoredRow[] {
  const bands = new Map<number, SearchRow[]>();
  for (const r of all) {
    if (r.impressions < minImpressions) continue;
    const band = Math.round(r.position);
    const members = bands.get(band);
    if (members) members.push(r);
    else bands.set(band, [r]);
  }
  return [...bands]
    .flatMap(([band, members]) => {
      const rate = members.length < GAP_MIN_ROWS ? null : median(members.map(clickRate));
      return members.map((r) => ({ ...r, band, rows: members.length, rate, gap: rate === null ? null : r.impressions * rate - r.clicks }));
    })
    .sort((a, b) => (b.gap ?? -Infinity) - (a.gap ?? -Infinity) || b.impressions - a.impressions || a.key.localeCompare(b.key));
}

export const isGap = (r: ScoredRow): r is ScoredRow & { rate: number; gap: number } =>
  r.rate !== null && r.gap !== null && r.gap > 0 && r.gap >= GAP_NOISE * Math.sqrt(r.impressions * r.rate);

export type OpportunityGroup = {
  heading: string;
  noun: string; // plural
  rows: SearchRow[];
  minImpressions: number;
  isBrand: (key: string) => boolean;
  show: (key: string) => string;
  also: { heading: string; keys: Set<string> }; // members of an existing finding, which gives only their count
};

const percent = (rate: number) => `${(100 * rate).toFixed(1)}%`;
const numbers = (r: SearchRow) => `${r.impressions} impressions, ${r.clicks} clicks (${percent(clickRate(r))}), position ${r.position.toFixed(1)}`;
const more = (count: number) => (count > SHOWN ? [`- ... and ${count - SHOWN} more`] : []);

function groupLines(g: OpportunityGroup): { lines: string[]; gaps: ScoredRow[] } {
  if (g.rows.length === 0) return { lines: [`### ${g.heading}`, `Not scored: no Search Console rows for ${g.noun} in this period.`, ""], gaps: [] };
  const enough = g.rows.filter((r) => r.impressions >= g.minImpressions);
  const scored = clickGaps(enough.filter((r) => !g.isBrand(r.key)), g.minImpressions);
  const gaps = scored.filter(isGap);
  const byKey = new Map(scored.map((r) => [r.key, r]));
  const ranked = new Set(gaps.map((r) => r.key));
  const rest = enough.filter((r) => g.also.keys.has(r.key) && !ranked.has(r.key)).sort((a, b) => b.impressions - a.impressions || a.key.localeCompare(b.key));
  const status = (key: string) => {
    const r = byKey.get(key);
    if (!r) return "Not scored: brand query.";
    if (r.rate === null) return `Not scored: ${r.rows} of the ${GAP_MIN_ROWS} ${g.noun} needed at position ${r.band}.`;
    return `Scored, no gap: not clearly under the usual rate for position ${r.band}.`;
  };
  const lines = [
    `### ${g.heading}`,
    `- Scored: ${scored.filter((r) => r.rate !== null).length} of ${g.rows.length} ${g.noun}. Not scored: ${g.rows.length - enough.length} under ${g.minImpressions} impressions, ${enough.length - scored.length} brand, ${scored.filter((r) => r.rate === null).length} at a position with fewer than ${GAP_MIN_ROWS} ${g.noun}.`,
    `- With a click gap: ${gaps.length}.`,
    ...gaps.slice(0, SHOWN).flatMap((r, i) => [
      `${i + 1}. ${g.show(r.key)}: ${Math.round(r.gap)} clicks under the usual rate. ${numbers(r)}; median of the ${r.rows} ${g.noun} at position ${r.band}: ${percent(r.rate)}.`,
      `   - Evidence: ${r.ids.join(", ")}`,
    ]),
    ...more(gaps.length),
    ...(rest.length === 0 ? [] : [
      "",
      `${g.also.heading}, by impressions${gaps.length > 0 ? " (those with a click gap are listed above)" : ""}:`,
      ...rest.slice(0, SHOWN).flatMap((r) => [`- ${g.show(r.key)}: ${numbers(r)}. ${status(r.key)}`, `   - Evidence: ${r.ids.join(", ")}`]),
      ...more(rest.length),
    ]),
    "",
  ];
  return { lines, gaps };
}

export function opportunitySection(groups: OpportunityGroup[]): { lines: string[]; finding: Finding | null } {
  if (groups.every((g) => g.rows.length === 0)) {
    return { lines: ["## Opportunities", "Not scored: no Search Console page or query rows for this period.", ""], finding: null };
  }
  const built = groups.map(groupLines);
  const gaps = built.flatMap((b) => b.gaps);
  const lines = [
    "## Opportunities",
    "- Which pages and queries to look at first. The usual rate is the median click rate of this site's own rows at the same rounded position in this period; the gap is the clicks missing against it.",
    "- Project-defined (docs/SCORING.md): not a ranking factor and not a forecast. Page rows and query rows count the same clicks, so do not add them up.",
    "",
    ...built.flatMap((b) => b.lines),
  ];
  const finding: Finding | null = gaps.length === 0 ? null : {
    id: "gsc-click-gap",
    title: `${gaps.length} page(s) or query(ies) with fewer clicks than this site usually gets at the same position`,
    severity: "low",
    confidence: "medium",
    basis: "inferred",
    description: "Compared with the median click rate of the site's own rows at the same rounded position. Project-defined. The cause is not measured: it can be the title, the intent, or other features on the results page.",
    affectedCount: gaps.length,
    evidenceIds: gaps.flatMap((r) => r.ids),
  };
  return { lines, finding };
}
