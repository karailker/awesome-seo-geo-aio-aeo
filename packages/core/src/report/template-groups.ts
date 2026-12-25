// Template groups (phase G1): crawled HTML pages grouped by URL path shape, judged per group on measured facts.
// All thresholds are project-defined (docs/SCORING.md); they are not search-engine ranking factors.
// A page with no static text that was not rendered has unknown text: it is never counted as thin or identical.

export const MIN_GROUP = 10; // groups with fewer pages are listed but not judged
export const MIN_MAIN_WORDS = 100; // a page under this many main-content words is "thin"
export const THIN_SHARE = 0.5; // flag a group when at least this share of pages with known text is thin
export const DUPLICATE_SHARE = 0.3; // flag a group when at least this share of pages share a content hash with another page
export const TITLE_UNIQUE_MIN = 0.7; // flag a group when fewer pages than this share have a title unique within the group
const MIN_SITEMAP_COVERAGE = 0.5; // below this share of a group's sitemap URLs crawled, the group is reported as partial
const EXAMPLE_CAP = 20;

export type TemplateRow = {
  id: string; url: string; title: string | null; description: string | null; words: number | null;
  rendered: number | null; signals: string | null; contentHash: string | null;
};
export type TemplateFact = { id: string; title: string; count: number; severity: "info" | "low" | "medium"; evidenceIds: string[] };

// Rule: the first path segment, or the first two when the first is a language code and the path has 3 or more
// segments. Pages with one segment or none are not a template and are not grouped.
export function templateKey(url: string): string | null {
  const segs = new URL(url).pathname.split("/").filter(Boolean);
  if (segs.length < 2) return null;
  const n = /^[a-z]{2}(-[a-z]{2})?$/i.test(segs[0] as string) && segs.length >= 3 ? 2 : 1;
  return `/${segs.slice(0, n).join("/")}/*`;
}

// A sample of a large site for crawling. The groups take turns, so small ones are taken whole and large ones share the
// rest; inside a group the picks are spread over the sorted list. The same input always gives the same sample.
export function sampleByTemplate(urls: string[], limit: number): { urls: string[]; groups: number; notSampled: string[] } {
  const buckets = new Map<string, string[]>(); // "" holds the pages with one path segment or none
  for (const url of [...new Set(urls)].sort()) {
    const key = templateKey(url) ?? "";
    const list = buckets.get(key);
    if (list) list.push(url);
    else buckets.set(key, [url]);
  }
  const order = [...buckets]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .map(([key, list]) => ({ key, list, take: 0 }));
  let left = Math.min(limit, order.reduce((n, b) => n + b.list.length, 0));
  while (left > 0) {
    for (const b of order) {
      if (left === 0) break;
      if (b.take < b.list.length) { b.take++; left--; }
    }
  }
  return {
    urls: order.flatMap((b) => Array.from({ length: b.take }, (_, i) => b.list[Math.floor((i * b.list.length) / b.take)] as string)),
    groups: order.filter((b) => b.key !== "").length,
    notSampled: order.filter((b) => b.take === 0).map((b) => b.key || "top-level pages"),
  };
}

export const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
};
const pct = (n: number, d: number) => (d === 0 ? "n/a" : n > 0 && n / d < 0.005 ? "under 1%" : `${Math.round((100 * n) / d)}%`);

const mainWords = (r: TemplateRow): number | null | undefined =>
  r.signals ? (JSON.parse(r.signals) as { main_word_count?: number | null }).main_word_count : null;
const unit = (r: TemplateRow) => (mainWords(r) ? "main-content words" : "words on the whole page");

// Same rule as the GEO word_count: main-content words when the crawler found a main element, else the page count.
function wordsOf(r: TemplateRow): number | null {
  if (!r.words && r.rendered !== 1) return null; // no static text and not rendered: unknown
  return mainWords(r) || r.words || 0;
}

export function templateSection(input: {
  rows: TemplateRow[]; // pages judged: 200 HTML, not redirected, not canonical elsewhere
  crawledUrls: string[]; // every 200 HTML page of the runs, judged or not
  excluded?: string[]; // why crawled pages are not in `rows`, e.g. "3 noindex"
  sitemapUrls: string[]; // every sitemap URL of the site
  inlinks: ((url: string) => number) | null; // null: the link graph was not judged
  minMainWords?: number; // project setting `thinContentWords`; default minWords
}): { lines: string[]; missing: string[]; facts: TemplateFact[] } {
  const { rows, sitemapUrls, inlinks } = input;
  const crawled = input.crawledUrls.length;
  const crawledSet = new Set(input.crawledUrls);
  const minWords = input.minMainWords ?? MIN_MAIN_WORDS;
  const groups = new Map<string, TemplateRow[]>();
  let ungrouped = 0;
  for (const r of rows) {
    const key = templateKey(r.url);
    if (key) groups.set(key, [...(groups.get(key) ?? []), r]);
    else ungrouped++;
  }
  const sitemapBy = new Map<string, number>();
  for (const u of sitemapUrls) {
    const key = templateKey(u);
    if (key) sitemapBy.set(key, (sitemapBy.get(key) ?? 0) + 1);
  }
  const small = [...groups.entries()].filter(([, g]) => g.length < MIN_GROUP);
  const judged = [...groups.entries()].filter(([, g]) => g.length >= MIN_GROUP).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));

  const lines = [
    `- Pages are grouped by path shape: the first path segment (or the first two after a language code). Groups need at least ${MIN_GROUP} pages to be judged. Thresholds are project-defined, not ranking factors: thin = under ${minWords} main-content words, or words on the whole page where no main content was found (group flagged at ${THIN_SHARE * 100}% of pages), identical content hash (flagged at ${DUPLICATE_SHARE * 100}%), unique title (flagged under ${TITLE_UNIQUE_MIN * 100}%).`,
    `- Grouped: ${rows.length - ungrouped} of ${crawled} crawled HTML page(s). Not grouped: ${[`${ungrouped} with no or one path segment`, ...(input.excluded ?? [])].join(", ")}.`,
  ];
  const missing: string[] = [];
  const hits = { thin: [] as string[], duplicate: [] as string[], title: [] as string[] }; // crawl row ids per flag
  let unknownTotal = 0;
  let partial = 0;
  let noMain = 0;

  for (const [key, g] of judged) {
    const known = g.flatMap((r) => { const w = wordsOf(r); return w === null ? [] : [{ r, w }]; });
    const unknown = g.length - known.length;
    unknownTotal += unknown;
    const thin = known.filter((k) => k.w < minWords);
    const hashCount = new Map<string, number>();
    for (const k of known) if (k.r.contentHash && k.w > 0) hashCount.set(k.r.contentHash, (hashCount.get(k.r.contentHash) ?? 0) + 1);
    const dup = known.filter((k) => k.r.contentHash && (hashCount.get(k.r.contentHash) ?? 0) > 1);
    const hashed = [...hashCount.values()].reduce((a, b) => a + b, 0);
    const uniqueOf = (pick: (r: TemplateRow) => string | null) => {
      const c = new Map<string, number>();
      for (const r of g) { const v = pick(r); if (v) c.set(v, (c.get(v) ?? 0) + 1); }
      return { n: g.filter((r) => { const v = pick(r); return v && c.get(v) === 1; }).length, c, pick };
    };
    const titles = uniqueOf((r) => r.title);
    const descs = uniqueOf((r) => r.description);
    const sharedTitle = g.filter((r) => r.title && (titles.c.get(r.title) ?? 0) > 1);
    const noMainSignal = known.filter((k) => !mainWords(k.r)).length;
    if (noMainSignal === known.length && known.length > 0) noMain++;

    const flags: string[] = [];
    // Words are judged on pages with known text only, and only when enough of them are known.
    if (known.length >= MIN_GROUP && thin.length / known.length >= THIN_SHARE) { flags.push("thin"); hits.thin.push(...thin.map((k) => k.r.id)); }
    if (hashed >= MIN_GROUP && dup.length / hashed >= DUPLICATE_SHARE) { flags.push("identical content"); hits.duplicate.push(...dup.map((k) => k.r.id)); }
    if (titles.n / g.length < TITLE_UNIQUE_MIN) { flags.push("titles not unique"); hits.title.push(...sharedTitle.map((r) => r.id)); }

    const sitemapN = sitemapBy.get(key) ?? 0;
    const crawledSitemap = sitemapUrls.filter((u) => templateKey(u) === key && crawledSet.has(u)).length;
    const coverage = sitemapN > 0 ? `${crawledSitemap} of ${sitemapN} sitemap URLs crawled; the group holds ${pct(sitemapN, sitemapUrls.length)} of all sitemap URLs` : "share of sitemap URLs: not known (no sitemap URL in this group)";
    if (sitemapN > 0 && crawledSitemap / sitemapN < MIN_SITEMAP_COVERAGE) partial++;
    const inl = inlinks ? median(g.map((r) => inlinks(r.url))) : null;

    const counted =
      noMainSignal === 0 ? "main-content words"
      : noMainSignal === known.length ? "words on the whole page"
      : `main-content words (${noMainSignal} of ${known.length} counted on the whole page)`;

    lines.push(
      `- ${key}: ${g.length} pages (${pct(g.length, crawled)} of crawled pages; ${coverage})${flags.length ? `; flagged: ${flags.join(", ")}` : ""}.`,
      known.length > 0
        ? `  - median ${median(known.map((k) => k.w))} ${counted}, minimum ${Math.min(...known.map((k) => k.w))}; word count unknown for ${unknown} of ${g.length}.`
        : `  - word count unknown for ${unknown} of ${g.length}.`,
      `  - unique title in group: ${pct(titles.n, g.length)}; unique description: ${pct(descs.n, g.length)}; identical content hash: ${hashed > 0 ? pct(dup.length, hashed) : "n/a"}.`,
      `  - median internal inlinks: ${inl === null ? "not judged (home page or links missing, or link targets not crawled)" : inl}.`,
    );
    const offenders = new Map<string, string[]>();
    const note = (r: TemplateRow, text: string) => offenders.set(r.id, [...(offenders.get(r.id) ?? []), text]);
    if (flags.includes("thin")) for (const k of thin) note(k.r, `${k.w} ${unit(k.r)}`);
    if (flags.includes("identical content")) for (const k of dup) note(k.r, `content hash shared with ${(hashCount.get(k.r.contentHash as string) as number) - 1} other page(s)`);
    if (flags.includes("titles not unique")) for (const r of sharedTitle) note(r, `shared title "${r.title}"`);
    const shown = g.filter((r) => offenders.has(r.id));
    for (const r of shown.slice(0, EXAMPLE_CAP)) lines.push(`  - ${r.url} — ${(offenders.get(r.id) as string[]).join("; ")} [row ${r.id}]`);
    if (shown.length > EXAMPLE_CAP) lines.push(`  - ... and ${shown.length - EXAMPLE_CAP} more`);
  }
  if (small.length > 0) lines.push(`- Groups below the minimum of ${MIN_GROUP} pages (not judged): ${small.map(([k, g]) => `${k} ${g.length}`).join(", ")}.`);
  if (judged.length === 0) lines.push("- No group reached the minimum size, so no template was judged.");

  if (unknownTotal > 0) missing.push(`Template groups: word count and content hash are unknown for ${unknownTotal} page(s) with no static text and no rendering (likely rendered by JavaScript). They are not counted as thin or identical. Crawl them again with render=true.`);
  if (noMain > 0) missing.push(`Template groups: ${noMain} group(s) have no main-content signal, so the whole-page word count was used (menus and footers included).`);
  if (partial > 0) missing.push(`Template groups: the crawl covers only part of ${partial} group(s) (under ${MIN_SITEMAP_COVERAGE * 100}% of their sitemap URLs crawled). Their figures describe the crawled pages only.`);

  const fact = (id: string, title: string, severity: TemplateFact["severity"], rows: string[]): TemplateFact => ({ id, title, severity, count: rows.length, evidenceIds: rows });
  const facts = [
    fact("technical-template-thin", "page(s) in template groups are thin (project-defined)", "low", hits.thin),
    fact("technical-template-duplicate", "page(s) in template groups share identical content", "medium", hits.duplicate),
    fact("technical-template-titles", "page(s) in template groups share a title (also counted per title above)", "info", hits.title),
  ];
  return { lines, missing, facts: facts.filter((f) => f.count > 0) };
}
