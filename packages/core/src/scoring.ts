// Project-defined technical score and action plan (docs/SCORING.md). Not a ranking factor of any search engine or
// AI platform. Built only from the counted facts of the technical audit.
import { PAGE_CHECKS } from "./report/page-checks.js";
import type { TechnicalFact } from "./report/technical-audit.js";

export const WEIGHTS = { high: 25, medium: 10, low: 4, info: 0 } as const;
const MAX_FAILED_SHARE = 0.5;
const MIN_SITEMAP_SHARE = 0.5; // below this share of the sitemap checked, the score is labelled as covering the checked pages only

export type ScoreBasis = { pages: number; unsignalled: number; errored: number; urls: number; sitemapChecked?: number; sitemapTotal?: number };

const points = (fact: TechnicalFact, pages: number) => WEIGHTS[fact.severity] * Math.min(1, fact.count / pages);

export function technicalScore(facts: TechnicalFact[], basis: ScoreBasis): { score: number | null; withheld: string | null; partialScope: string | null } {
  const withheld =
    basis.pages === 0 ? "no HTML page was fetched"
    : basis.unsignalled > 0 ? `${basis.unsignalled} page(s) were crawled without page signals`
    : basis.errored / basis.urls > MAX_FAILED_SHARE ? `${basis.errored} of ${basis.urls} URLs failed or were not checked`
    : null;
  if (withheld) return { score: null, withheld, partialScope: null };
  const lost = facts.reduce((sum, f) => sum + points(f, basis.pages), 0);
  const { sitemapChecked = 0, sitemapTotal = 0 } = basis;
  const partialScope = sitemapTotal > 0 && sitemapChecked / sitemapTotal < MIN_SITEMAP_SHARE ? `only ${sitemapChecked} of ${sitemapTotal} sitemap URLs were checked` : null;
  // 100 means nothing above information level was found; a small share must not round that away.
  const highest = facts.some((f) => f.severity !== "info") ? 99 : 100;
  return { score: Math.max(0, Math.min(highest, Math.round(100 - lost))), withheld: null, partialScope };
}

type Action = { fix: string; verify: string };
const recrawl = "crawl again and check that the count in this section falls";
const transport = "run the transport check again";
const act = (fix: string, verify = recrawl): Action => ({ fix, verify });

export const ACTIONS: Record<string, Action> = {
  ...Object.fromEntries(PAGE_CHECKS.flatMap((c) => (c.fix ? [[c.id, act(c.fix)]] : []))),
  "technical-noindex": act("remove noindex from pages that should appear in search; keep it where intended"),
  "technical-status-problems": act("restore the page, or redirect it to its replacement and fix links to it"),
  "technical-search-pages-not-crawled": act("crawl these URLs (gsc-urls) to learn their status", "run technical-audit with the new run"),
  "technical-canonical-missing": act("add a self-referencing canonical link"),
  "technical-canonical-differs": act("point the canonical to the URL that should be indexed, or redirect to it"),
  "technical-titles-shared": act("give each page a title that describes it"),
  "technical-title-missing": act("add a title"),
  "technical-no-h1": act("add one h1 that names the page topic"),
  "technical-viewport-missing": act('add <meta name="viewport" content="width=device-width, initial-scale=1">'),
  "technical-img-alt-missing": act('add alt text, or alt="" for decorative images'),
  "technical-description-missing": act("add a meta description"),
  "technical-first-image-lazy": act("remove loading=lazy from the image shown first in the main content", "crawl again, then measure LCP with a lab run"),
  "technical-links-broken": act("update or remove links to URLs that return an error"),
  "technical-links-orphan": act("link these pages from a relevant page, or remove them from the sitemap"),
  "technical-tls-problem": act("renew or correct the certificate", transport),
  "technical-http-not-redirected": act("redirect http to https with a 301 or 308", transport),
  "technical-two-hosts": act("redirect one of www and non-www to the other", transport),
  "technical-sitemap-not-indexable": act("list only 200, indexable, canonical URLs in the sitemap"),
  "technical-hreflang-code": act("use ISO 639-1 language and ISO 3166-1 region codes, or x-default"),
  "technical-hreflang-self": act("add an hreflang entry for the page itself"),
  "technical-hreflang-return": act("add the matching hreflang link on the target page"),
  "technical-hreflang-target": act("point hreflang to the final URL that answers 200"),
  "technical-template-thin": act("write more specific main content for the thin pages of the template, or merge or remove pages with nothing of their own", "crawl again and check that the template group is no longer flagged"),
  "technical-template-duplicate": act("give each page of the template its own content, or point duplicates to one canonical page", "crawl again and check that the template group is no longer flagged"),
  "technical-render-differs": act("send title, canonical, robots and main text in the server HTML", "crawl with render=true again"),
};

// Non-information facts, largest point loss first, with the fix and the check for each.
export function actionItems(facts: TechnicalFact[], pages: number) {
  return facts
    .filter((f) => f.severity !== "info")
    .sort((a, b) => points(b, Math.max(1, pages)) - points(a, Math.max(1, pages)) || b.count - a.count)
    .map((f) => ({ id: f.id, severity: f.severity, count: f.count, title: f.title, fix: ACTIONS[f.id]?.fix ?? "see the section in the technical audit", verify: ACTIONS[f.id]?.verify ?? recrawl }));
}

export function actionPlan(facts: TechnicalFact[], pages: number): string[] {
  return actionItems(facts, pages).flatMap((a, i) => [`${i + 1}. [${a.severity}] ${a.count} ${a.title} (${a.id})`, `   - Fix: ${a.fix}`, `   - Verify: ${a.verify}`]);
}
