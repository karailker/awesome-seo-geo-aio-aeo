// Content and intent rules (project-defined, docs/SCORING.md). Readability formulas are published ones; the
// thresholds, keyword lists and page classes are this project's and are not ranking factors of any search engine.

export type Prose = { language: string; words: number; sentences: number; syllables: number };
export const READABLE_MIN_WORDS = 100;
export const HARD_BELOW = 50; // both formulas call a text under 50 difficult

// Flesch Reading Ease (English) and Ateşman (its Turkish adaptation). Null when there is too little prose to judge.
export function readability(prose: Prose | null | undefined): { formula: "flesch" | "atesman"; score: number } | null {
  if (!prose || prose.words < READABLE_MIN_WORDS || prose.sentences === 0) return null;
  const perSentence = prose.words / prose.sentences;
  const perWord = prose.syllables / prose.words;
  if (prose.language === "en") return { formula: "flesch", score: Math.round(206.835 - 1.015 * perSentence - 84.6 * perWord) };
  if (prose.language === "tr") return { formula: "atesman", score: Math.round(198.825 - 40.175 * perWord - 2.61 * perSentence) };
  return null;
}

export type Intent = "navigational" | "local" | "transactional" | "informational";

// Turkish and English terms, mirrored from knowledge/intent-*.txt (a test keeps them equal). "*" matches any ending.
export const INTENT_TERMS: Record<Intent, string[]> = {
  navigational: ["login", "log in", "sign in", "account", "official site", "giriş", "üye girişi", "hesabım", "resmi sitesi", "iletişim"],
  local: ["near me", "nearby", "opening hours", "directions", "yakınımda*", "yakındaki", "yakın*daki", "en yakın", "adresi", "nerede", "çalışma saatleri", "yol tarifi"],
  transactional: ["buy", "price*", "order", "cheap*", "discount*", "coupon*", "deal*", "for sale", "shop", "satın al*", "fiyat*", "sipariş*", "ucuz*", "indirim*", "kupon*", "satılık", "kirala*"],
  informational: ["how", "what", "why", "when", "guide", "tutorial", "examples", "meaning", "vs", "nasıl", "nedir", "neden", "ne demek", "ne zaman", "rehber*", "örnek*", "anlamı", "farkı", "hakkında"],
};

// Which class wins when a query has terms of more than one.
const ORDER: Intent[] = ["local", "transactional", "informational", "navigational"];

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const wordMatches = (word: string, term: string) => {
  const [head, tail] = term.split("*");
  return tail === undefined ? word === term : word.startsWith(head as string) && word.endsWith(tail);
};
const hasTerm = (query: string[], term: string) => {
  const parts = term.split(" ");
  return query.some((_, i) => parts.every((part, j) => wordMatches(query[i + j] ?? "", part)));
};

// Does the query name the brand? A brand term matches as whole words and may be several words.
export function isBranded(query: string, brandTerms: string | string[]): boolean {
  const found = words(query);
  return [brandTerms].flat().some((term) => {
    const parts = words(term);
    return parts.length > 0 && hasTerm(found, parts.join(" "));
  });
}

// A query naming the brand is navigational; a query with no listed term has no class.
export function classifyQuery(query: string, brand: string | string[]): Intent | null {
  if (isBranded(query, brand)) return "navigational";
  const found = words(query);
  return ORDER.find((intent) => INTENT_TERMS[intent].some((term) => hasTerm(found, term))) ?? null;
}

const SCHEMA_CLASS: [Intent, string[]][] = [
  ["transactional", ["Product", "ProductGroup", "Offer"]],
  ["informational", ["Article", "NewsArticle", "BlogPosting", "HowTo", "FAQPage", "QAPage"]],
  ["local", ["LocalBusiness", "Restaurant", "Store"]],
];
const PATH_CLASS: [Intent, RegExp][] = [
  ["informational", /^(blog|blogs|rehber|guide|guides|news|haber|haberler|makale|articles?|nedir|help|yardim)$/i],
  ["transactional", /^(products?|urun|urunler|ürün|ürünler|collections|shop|magaza|mağaza|kategori|category|cart|sepet)$/i],
];

// What the page is built to serve: its schema type, else its first path segment (after a language code).
export function pageClass(url: string, types: string[]): Intent | null {
  const byType = SCHEMA_CLASS.find(([, names]) => names.some((n) => types.includes(n)));
  if (byType) return byType[0];
  const segments = new URL(url).pathname.split("/").filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch { return s; } });
  if (segments.length === 0) return "navigational";
  const first = /^[a-z]{2}(-[a-z]{2})?$/i.test(segments[0] as string) ? segments[1] : segments[0];
  return PATH_CLASS.find(([, pattern]) => pattern.test(first ?? ""))?.[0] ?? null;
}

const TOP_QUERIES = 10;
export const MISMATCH_MIN_IMPRESSIONS = 50;
export const MISMATCH_SHARE = 0.6;

// The page's top queries are mostly one class and the page serves another. Brand (navigational) queries and
// navigational pages are left out: a searcher for the brand is served by any page of the site.
export function intentMismatch(
  queries: { query: string; impressions: number }[],
  type: Intent | null,
  brand: string | string[],
): { queryClass: Intent; share: number } | null {
  if (!type || type === "navigational") return null;
  const top = [...queries].sort((a, b) => b.impressions - a.impressions).slice(0, TOP_QUERIES);
  const total = top.reduce((n, q) => n + q.impressions, 0);
  if (total < MISMATCH_MIN_IMPRESSIONS) return null;
  const byClass = new Map<Intent, number>();
  for (const q of top) {
    const intent = classifyQuery(q.query, brand);
    if (intent) byClass.set(intent, (byClass.get(intent) ?? 0) + q.impressions);
  }
  const [best] = [...byClass.entries()].sort((a, b) => b[1] - a[1]);
  if (!best || best[0] === "navigational" || best[0] === type || best[1] / total < MISMATCH_SHARE) return null;
  return { queryClass: best[0], share: Math.round((100 * best[1]) / total) / 100 };
}

export const brandOf = (origin: string): string => new URL(origin).hostname.replace(/^www\./, "").split(".")[0] ?? "";
