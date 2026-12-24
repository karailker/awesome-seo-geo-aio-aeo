// Page checks read from one crawl record: document basics, links, address and size (docs/SCORING.md). Each entry is
// one technical fact. A check returns the detail to list, or false when the page is fine or the run did not record
// what it needs. Severities and thresholds are project-defined, not ranking factors.
import { comparableUrl } from "../domain.js";
import { isNoindex } from "../indexability.js";
import type { Row, TechnicalFact } from "./technical-audit.js";

export const TITLE_MIN = 30;
export const HTML_MAX_BYTES = 2_000_000;
export const DOM_MAX_DEPTH = 32;
export const DOM_MAX_CHILDREN = 60;
const TITLE_SHARE_MIN = 0.3;
const DESCRIPTION_SHARE_MIN = 0.2;
const TRACKING = /^(utm_.*|fbclid|gclid|mc_cid|mc_eid|_ga|ref)$/i;
// Thirty characters is a few English words but a full title in Chinese, Japanese or Thai.
export const UNSPACED = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff]/;

export type PageSignals = {
  meta_robots?: string | null;
  x_robots_tag?: string | null;
  html_bytes?: number;
  header_charset?: string | null;
  doc?: {
    doctype: boolean;
    charset: string | null;
    lang: boolean;
    duplicate_tags: number;
    meta_refresh: boolean;
    frames: number;
    deprecated_tags: string[];
    og_url: string | null;
    http_links: number;
    generic_anchors: number;
    mixed_content: number;
    dom_depth: number;
    dom_width: number;
    placeholder: boolean;
    ai_directive: boolean;
    title_share: number | null;
    description_share: number | null;
  };
};

// own: the page is judged for its own title and description (not redirected, canonical not elsewhere).
export type PageContext = { row: Row; signals: PageSignals; own: boolean; queryVariant: boolean };

export type PageCheck = {
  id: string;
  title: string;
  label: string;
  severity: TechnicalFact["severity"];
  fix?: string;
  find: (page: PageContext) => string | false;
};

const share = (value: number) => `${Math.round(value * 100)}% of its words appear in the page text`;
const parameters = (url: string) => [...new URL(url).searchParams.keys()].filter((k) => !TRACKING.test(k));

export const PAGE_CHECKS: PageCheck[] = [
  {
    id: "technical-title-short", title: "page(s) have a short title", label: `Titles under ${TITLE_MIN} characters`, severity: "info",
    find: ({ row, own }) => own && !!row.title && row.title.length < TITLE_MIN && !UNSPACED.test(row.title) && `${row.title.length} characters: "${row.title}"`,
  },
  {
    id: "technical-title-not-reflected", title: "page(s) have a title whose words are not in the page text", label: "Title words missing from the text", severity: "info",
    find: ({ signals, own }) => {
      const value = signals.doc?.title_share;
      return own && typeof value === "number" && value < TITLE_SHARE_MIN && share(value);
    },
  },
  {
    id: "technical-description-not-reflected", title: "page(s) have a description whose words are not in the page text", label: "Description words missing from the text", severity: "info",
    find: ({ signals, own }) => {
      const value = signals.doc?.description_share;
      return own && typeof value === "number" && value < DESCRIPTION_SHARE_MIN && share(value);
    },
  },
  {
    id: "technical-duplicate-tags", title: "page(s) repeat the title, description or canonical tag", label: "Repeated title, description or canonical tags", severity: "low",
    fix: "keep one title, one meta description and one canonical per page",
    find: ({ signals }) => !!signals.doc?.duplicate_tags && `${signals.doc.duplicate_tags} of these tags appear more than once`,
  },
  {
    id: "technical-og-url-differs", title: "page(s) have an og:url that differs from the canonical", label: "og:url differs from the canonical", severity: "info",
    find: ({ row, signals }) => {
      const og = signals.doc?.og_url;
      return !!og && !!row.canonical && comparableUrl(og) !== comparableUrl(row.canonical) && `og:url ${og}, canonical ${row.canonical}`;
    },
  },
  {
    id: "technical-nofollow", title: "page(s) tell search engines not to follow their links", label: "nofollow pages", severity: "info",
    find: ({ signals }) => [signals.meta_robots, signals.x_robots_tag].some((v) => /\b(nofollow|none)\b/i.test(v ?? "")) && !isNoindex(signals.meta_robots) && "robots rules include nofollow",
  },
  {
    id: "technical-meta-refresh", title: "page(s) redirect with a meta refresh", label: "Meta refresh redirects", severity: "low",
    fix: "replace the meta refresh with a 301 redirect",
    find: ({ signals }) => !!signals.doc?.meta_refresh && "meta refresh with a URL",
  },
  {
    id: "technical-doctype-missing", title: "page(s) have no HTML doctype", label: "No <!doctype html>", severity: "low",
    fix: "start the document with <!doctype html>",
    find: ({ signals }) => signals.doc?.doctype === false && "does not start with <!doctype html>",
  },
  {
    id: "technical-charset-missing", title: "page(s) declare no character set", label: "No character set", severity: "low",
    fix: 'add <meta charset="utf-8">',
    find: ({ signals }) => !!signals.doc && !signals.doc.charset && !signals.header_charset && "no meta charset and none in Content-Type",
  },
  {
    id: "technical-charset-mismatch", title: "page(s) declare two different character sets", label: "Character set differs between HTML and header", severity: "low",
    fix: "declare the same character set in the HTML and the Content-Type header",
    find: ({ signals }) => {
      const meta = signals.doc?.charset;
      return !!meta && !!signals.header_charset && meta !== signals.header_charset && `meta ${meta}, header ${signals.header_charset}`;
    },
  },
  {
    id: "technical-lang-missing", title: "page(s) have no lang attribute", label: "No lang on <html>", severity: "low",
    fix: 'set the page language, for example <html lang="en">',
    find: ({ signals }) => signals.doc?.lang === false && "<html> has no lang attribute",
  },
  {
    id: "technical-frames", title: "page(s) use frames", label: "Frames", severity: "medium",
    fix: "move the framed content into the page",
    find: ({ signals }) => !!signals.doc?.frames && `${signals.doc.frames} frame element(s)`,
  },
  {
    id: "technical-deprecated-tags", title: "page(s) use obsolete HTML tags", label: "Obsolete HTML tags", severity: "info",
    find: ({ signals }) => !!signals.doc?.deprecated_tags.length && signals.doc.deprecated_tags.join(", "),
  },
  {
    id: "technical-placeholder-text", title: "page(s) contain placeholder text", label: "Placeholder text", severity: "medium",
    fix: "replace the placeholder text with real content",
    find: ({ signals }) => !!signals.doc?.placeholder && "lorem ipsum in the visible text",
  },
  {
    id: "technical-ai-directive", title: "page(s) contain text written as an instruction to an AI", label: "Instructions to AI systems", severity: "low",
    fix: "remove the text, or confirm it is quoted content and not a hidden instruction",
    find: ({ signals }) => !!signals.doc?.ai_directive && "text reads as an instruction to an AI system",
  },
  {
    id: "technical-anchor-generic", title: "page(s) have links with generic text", label: "Generic link text", severity: "info",
    find: ({ signals }) => !!signals.doc?.generic_anchors && `${signals.doc.generic_anchors} link(s) outside menus and footers`,
  },
  {
    id: "technical-links-http", title: "page(s) link to http:// addresses", label: "Links to http://", severity: "low",
    fix: "link to the https:// address",
    find: ({ signals }) => !!signals.doc?.http_links && `${signals.doc.http_links} link(s)`,
  },
  {
    id: "technical-mixed-content", title: "page(s) load resources over http", label: "Mixed content", severity: "medium",
    fix: "load every image, script, style and frame over https",
    find: ({ signals }) => !!signals.doc?.mixed_content && `${signals.doc.mixed_content} resource(s)`,
  },
  {
    id: "technical-url-params", title: "URL(s) carry query parameters", label: "Query parameters (tracking ones and expected variants left out)", severity: "info",
    find: ({ row, queryVariant }) => !queryVariant && parameters(row.url).length > 0 && parameters(row.url).join(", "),
  },
  {
    id: "technical-url-double-slash", title: "URL(s) have a double slash in the path", label: "Double slash in the path", severity: "info",
    find: ({ row }) => new URL(row.url).pathname.includes("//") && "path contains //",
  },
  {
    id: "technical-html-large", title: "page(s) send more than 2 MB of HTML", label: "HTML over 2 MB", severity: "low",
    fix: "split the page or remove inlined data so the HTML is under 2 MB",
    find: ({ signals }) => (signals.html_bytes ?? 0) > HTML_MAX_BYTES && `${signals.html_bytes} bytes`,
  },
  {
    id: "technical-dom-deep", title: "page(s) nest elements very deeply", label: `More than ${DOM_MAX_DEPTH} levels of elements`, severity: "info",
    find: ({ signals }) => (signals.doc?.dom_depth ?? 0) > DOM_MAX_DEPTH && `${signals.doc?.dom_depth} levels`,
  },
  {
    id: "technical-dom-wide", title: "page(s) have an element with very many children", label: `An element with more than ${DOM_MAX_CHILDREN} children`, severity: "info",
    find: ({ signals }) => (signals.doc?.dom_width ?? 0) > DOM_MAX_CHILDREN && `${signals.doc?.dom_width} children`,
  },
];
