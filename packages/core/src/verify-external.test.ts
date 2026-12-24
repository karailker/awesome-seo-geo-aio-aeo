import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openStore, upsertPage, upsertSite, type Store } from "./db/store.js";
import { ingestCrawlJsonl } from "./ingest/crawl.js";
import { decide, loadFacts, readExternalAudit, readClaims, renderVerify, verifyExternal, type Claim, type Facts } from "./verify-external.js";

const O = "https://example.com";
const SITE = "s1";

type Page = {
  status?: number; chain?: { from: string; status: number; to: string }[]; final?: string; title?: string | null; description?: string | null; canonical?: string | null;
  h1?: string[]; words?: number; rendered?: boolean; links?: string[]; schema?: object[]; images?: (string | null)[]; robots?: string | null; main?: number;
};
const line = (run: string, path: string, p: Page = {}) =>
  JSON.stringify({
    run_id: run, url: `${O}${path}`, fetched_at: "2026-12-24T10:00:00.000Z", status: p.status ?? 200, final_url: p.final ?? `${O}${path}`, redirect_chain: p.chain ?? [],
    content_type: "text/html", title: p.title === undefined ? `Title of ${path}` : p.title, meta_description: p.description === undefined ? null : p.description,
    canonical: p.canonical === undefined ? `${O}${path}` : p.canonical, lang: "en", hreflang: [], headings: (p.h1 ?? ["H"]).map((text) => ({ level: 1, text })),
    word_count: p.words ?? 100, content_hash: "sha256:x", structured_data: (p.schema ?? []).map((item) => ({ syntax: "json-ld", type: null, item })),
    robots_allowed: true, raw_html_path: null, rendered: p.rendered ?? false, errors: [],
    signals: { main_word_count: p.main ?? null, meta_robots: p.robots ?? null, x_robots_tag: null, links: (p.links ?? []).map((l) => `${O}${l}`), images: { list: (p.images ?? []).map((alt) => ({ alt })) } },
  });

let dir: string;
let store: Store;
let facts: Facts;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "core-verify-"));
  store = openStore(join(dir, "verify.sqlite"));
  upsertSite(store, { id: SITE, name: "Example", canonicalOrigin: O, sitemapUrl: null, urlCap: 500, createdAt: "2026-12-24T09:00:00.000Z" });
  const raw = [
    line("raw", "/", { links: ["/a", "/b"] }),
    line("raw", "/a", { words: 0, h1: [], title: "Same", links: ["/b"], images: [null, "", "cat"], schema: [{ "@graph": [{ "@type": "Product", offers: { "@type": "Offer", price: "1" } }] }] }),
    line("raw", "/b", { title: "Same", canonical: `${O}/a`, robots: "noindex", description: "x".repeat(160) }),
    line("raw", "/gone", { status: 404 }),
    line("raw", "/menu", { words: 100, main: 20 }),
    line("raw", "/moved", { chain: [{ from: `${O}/moved`, status: 301, to: `${O}/b` }], final: `${O}/b` }),
  ];
  ingestCrawlJsonl(store, SITE, raw.join("\n"), null);
  ingestCrawlJsonl(store, SITE, line("render", "/a", { words: 300, rendered: true, h1: ["One"], schema: [{ "@type": "https://schema.org/FAQPage" }] }), null);
  for (const [path, lastmod] of [["/a", null], ["/b", null]] as const) {
    upsertPage(store, { id: `sm${path}`, siteId: SITE, url: `${O}${path}`, source: "sitemap", lastmod, firstSeenAt: "2026-12-24T09:00:00.000Z", lastSeenAt: "2026-12-24T09:00:00.000Z" });
    store.sqlite.prepare("UPDATE pages SET source = 'sitemap' WHERE url = ?").run(`${O}${path}`);
  }
  facts = loadFacts(store, SITE, O, {
    access: JSON.stringify({ ok: true, data: { siteRoot: `${O}/`, agentReadiness: { contentSignals: [] }, llmsTxt: { present: true } } }),
    transport: JSON.stringify({ ok: true, data: { origin: O, headers: { "content-security-policy": null, "x-frame-options": "DENY" } } }),
  });
});

afterAll(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const a = `${O}/a`;
const b = `${O}/b`;
const verdict = (claim: Claim) => decide(claim, facts).verdict;

describe("decide", () => {
  it.each<[string, Claim, string]>([
    ["a 404", { type: "status", url: `${O}/gone`, status: 404 }, "confirmed"],
    ["a status the page does not have", { type: "status", url: a, status: 404 }, "contradicted"],
    ["the first status of a redirect", { type: "status", url: `${O}/moved`, status: 301 }, "confirmed"],
    ["another spelling of a crawled URL", { type: "status", url: `${a}/`, status: 200 }, "not checkable"],
    ["a page fact of a redirected URL", { type: "h1_count", url: `${O}/moved`, op: "eq", value: 1 }, "not checkable"],
    ["a page fact of a 404", { type: "word_count", url: `${O}/gone`, op: "lte", value: 500 }, "not checkable"],
    ["noindex", { type: "noindex", url: b, value: true }, "confirmed"],
    ["a canonical that points elsewhere", { type: "canonical", url: b, equals: a }, "confirmed"],
    ["a missing canonical that exists", { type: "canonical", url: a, equals: null }, "contradicted"],
    ["a missing description, counted as length 0", { type: "text_length", url: a, field: "meta_description", op: "eq", value: 0 }, "confirmed"],
    ["a length exactly on the limit", { type: "text_length", url: b, field: "meta_description", op: "gte", value: 160 }, "confirmed"],
    ["a length one past it", { type: "text_length", url: b, field: "meta_description", op: "gte", value: 161 }, "contradicted"],
    ["a shared title", { type: "duplicate", url: a, other: b, field: "title" }, "confirmed"],
    ["two absent descriptions", { type: "duplicate", url: a, other: `${O}/`, field: "meta_description" }, "not checkable"],
    ["no H1 in raw HTML", { type: "h1_count", url: a, op: "eq", value: 0 }, "confirmed"],
    ["an H1 after rendering", { type: "h1_count", url: a, op: "eq", value: 0, source: "rendered" }, "contradicted"],
    ["an empty raw page", { type: "word_count", url: a, op: "lte", value: 0 }, "confirmed"],
    ["words after rendering", { type: "word_count", url: a, op: "gte", value: 300, source: "rendered" }, "confirmed"],
    ["a rendered fact of a page never rendered", { type: "word_count", url: b, op: "gte", value: 1, source: "rendered" }, "not checkable"],
    ["inlinks in a complete graph", { type: "inlinks", url: b, op: "eq", value: 2 }, "confirmed"],
    ["an orphan claim for a linked page", { type: "inlinks", url: a, op: "eq", value: 0 }, "contradicted"],
    ["a schema type nested in @graph", { type: "schema", url: a, schemaType: "Offer", present: true }, "confirmed"],
    ["a missing property", { type: "schema", url: a, schemaType: "Offer", property: "shippingDetails", present: false }, "confirmed"],
    ["a property of a type the page lacks", { type: "schema", url: a, schemaType: "Article", property: "author", present: false }, "not checkable"],
    ["a type that only appears after rendering", { type: "schema", url: a, schemaType: "FAQPage", present: false }, "confirmed"],
    ["the same type in the rendered page", { type: "schema", url: a, schemaType: "FAQPage", present: true, source: "rendered" }, "confirmed"],
    ["an image without alt, however it is counted", { type: "images_without_alt", url: a, op: "gte", value: 1 }, "confirmed"],
    ["more images without alt than any count gives", { type: "images_without_alt", url: a, op: "gte", value: 3 }, "contradicted"],
    ["a count that depends on whether alt=\"\" is included", { type: "images_without_alt", url: a, op: "eq", value: 1 }, "not checkable"],
    ["a length both the page and <main> are under", { type: "word_count", url: `${O}/menu`, op: "lte", value: 299 }, "confirmed"],
    ["a length neither reaches", { type: "word_count", url: `${O}/menu`, op: "gte", value: 150 }, "contradicted"],
    ["a length only <main> is under", { type: "word_count", url: `${O}/menu`, op: "lte", value: 50 }, "not checkable"],
    ["a sitemap without lastmod", { type: "sitemap_lastmod", state: "none" }, "confirmed"],
    ["a header that is not sent", { type: "security_header", name: "Content-Security-Policy", present: false }, "confirmed"],
    ["a header the check does not record", { type: "security_header", name: "permissions-policy", present: false }, "not checkable"],
    ["no Content-Signal", { type: "content_signal", present: false }, "confirmed"],
    ["llms.txt", { type: "llms_txt", present: false }, "contradicted"],
  ])("%s", (_name, claim, expected) => {
    expect(verdict(claim)).toBe(expected);
  });

  it("cites the crawl row it decided from", () => {
    expect(decide({ type: "status", url: a, status: 200 }, facts).rowIds).toHaveLength(1);
  });

  it("keeps the last real answer when a later fetch was rate limited", () => {
    const limited = { ...(JSON.parse(line("limited", "/b", { status: 429 })) as object), fetched_at: "2026-12-24T11:00:00.000Z", errors: [{ code: "RATE_LIMITED", message: "429", retryable: true }] };
    ingestCrawlJsonl(store, SITE, JSON.stringify(limited), null);

    expect(decide({ type: "status", url: b, status: 200 }, loadFacts(store, SITE, O)).verdict).toBe("confirmed");
  });

  it("does not count links of a page last crawled before the audit", () => {
    const old = { ...(JSON.parse(line("old", "/old-linker", { links: ["/a"] })) as object), fetched_at: "2026-11-01T10:00:00.000Z" };
    ingestCrawlJsonl(store, SITE, JSON.stringify(old), null);

    expect(decide({ type: "inlinks", url: a, op: "gte", value: 2 }, loadFacts(store, SITE, O)).verdict).toBe("confirmed");
    expect(decide({ type: "inlinks", url: a, op: "gte", value: 2 }, loadFacts(store, SITE, O, { since: "2026-12-09" })).verdict).toBe("contradicted");
  });

  it("rejects a check file of another site", () => {
    const access = JSON.stringify({ data: { siteRoot: "https://other.example/", llmsTxt: { present: true } } });

    expect(() => loadFacts(store, SITE, O, { access })).toThrow(/other\.example/);
  });

  it("uses a lower bound when the link graph is incomplete", () => {
    const partial = loadFacts(store, SITE, O, { runIds: ["partial"] });
    ingestCrawlJsonl(store, SITE, [line("partial", "/", { links: ["/a", "/never"] }), line("partial", "/a")].join("\n"), null);
    const later = loadFacts(store, SITE, O, { runIds: ["partial"] });

    expect(decide({ type: "inlinks", url: a, op: "gte", value: 1 }, later).verdict).toBe("confirmed");
    expect(decide({ type: "inlinks", url: a, op: "lte", value: 1 }, later).verdict).toBe("not checkable");
    expect(decide({ type: "content_signal", present: true }, partial)).toMatchObject({ verdict: "not checkable" });
  });
});

const AUDIT = JSON.stringify({
  meta: { domain: "example.com", audit_date: "2026-12-09" },
  categories: [
    {
      name: "Technical SEO",
      findings: [
        { title: "Page A ships an empty shell", severity: "High", description: "/a returns 0 server-rendered words and has no H1.", verify_check: "curl /a shows text." },
        { title: "Brand is weak off-site", severity: "High", description: "A search for the brand does not return the site.", verify_check: "Search again." },
      ],
    },
  ],
});
const audit = readExternalAudit(AUDIT);
const claims = (over: object) => JSON.stringify([{ finding: 1, quote: "/a returns 0 server-rendered words", claims: [{ type: "word_count", url: a, op: "lte", value: 0 }], ...over }]);

describe("readClaims", () => {
  it("gives one entry per finding, in order, also for findings the file does not name", () => {
    const entries = readClaims(claims({}), audit, O);

    expect(entries.map((e) => [e.finding, e.claims.length, e.reason])).toEqual([[1, 1, undefined], [2, 0, "no claim was written for this finding"]]);
    expect(entries[0]?.claims[0]?.chosenUrl).toBe(false);
  });

  it("marks a URL the finding does not name", () => {
    expect(readClaims(claims({ claims: [{ type: "status", url: b, status: 200 }] }), audit, O)[0]?.claims[0]?.chosenUrl).toBe(true);
  });

  it.each<[string, object, RegExp]>([
    ["a quote that is not in the finding", { quote: "/a returns 500 server-rendered words" }, /finding 1.*quote/],
    ["a quote too short to mean anything", { quote: "/a" }, /finding 1.*quote/],
    ["a URL on another site", { claims: [{ type: "status", url: "https://evil.example/a", status: 200 }] }, /another origin/],
    ["an unknown claim type", { claims: [{ type: "run_command", url: a }] }, /Invalid claims/],
    ["an extra field", { claims: [{ type: "status", url: a, status: 200, note: "x" }] }, /Invalid claims/],
    ["a finding number that does not exist", { finding: 3 }, /no finding 3/],
  ])("rejects %s", (_name, over, message) => {
    expect(() => readClaims(claims(over), audit, O)).toThrow(message);
  });

  it("rejects an audit file that is too large or has no findings", () => {
    expect(() => readExternalAudit("x".repeat(5 * 1024 * 1024 + 1))).toThrow(/5 MB/);
    expect(() => readExternalAudit("{}")).toThrow(/claude-seo/);
  });
});

describe("verifyExternal", () => {
  it.each<[string, Claim[], string]>([
    ["all held", [{ type: "word_count", url: a, op: "lte", value: 0 }, { type: "h1_count", url: a, op: "eq", value: 0 }], "confirmed"],
    ["one failed", [{ type: "word_count", url: a, op: "lte", value: 0 }, { type: "h1_count", url: a, op: "eq", value: 1 }], "mixed"],
    ["all failed", [{ type: "h1_count", url: a, op: "eq", value: 1 }, { type: "status", url: `${O}/unseen`, status: 200 }], "contradicted"],
    ["one unknown", [{ type: "h1_count", url: a, op: "eq", value: 0 }, { type: "status", url: `${O}/unseen`, status: 200 }], "partly confirmed"],
    ["all unknown", [{ type: "status", url: `${O}/unseen`, status: 200 }], "not checkable"],
  ])("sums up a finding where %s", (_name, list, expected) => {
    const entries = readClaims(claims({ claims: list }), audit, O);

    expect(verifyExternal(audit, entries, facts).findings[0]?.verdict).toBe(expected);
  });

  it("lists the URLs no run has, for a follow-up crawl", () => {
    const entries = readClaims(claims({ claims: [{ type: "status", url: `${O}/unseen`, status: 200 }, { type: "h1_count", url: b, op: "eq", value: 1, source: "rendered" }] }), audit, O);

    expect(verifyExternal(audit, entries, facts)).toMatchObject({ toCrawl: [`${O}/unseen`], toRender: [b] });
  });

  it("labels a verdict from a row older than the audit and asks for the page again", () => {
    const newer = readExternalAudit(AUDIT.replace("2026-12-09", "2026-12-25"));
    const result = verifyExternal(newer, readClaims(claims({}), newer, O), facts);

    expect(result.findings[0]?.claims[0]).toMatchObject({ verdict: "confirmed", stale: true });
    expect(result.toCrawl).toEqual([a]);
    expect(renderVerify(O, newer, result)).toContain("older than the audit");
  });

  it("renders the quote beside the claim and says what the verdicts cover", () => {
    const text = renderVerify(O, audit, verifyExternal(audit, readClaims(claims({}), audit, O), facts));

    expect(text).toContain("dated 2026-12-09");
    expect(text).toContain("/a returns 0 server-rendered words");
    expect(text).toContain("word_count");
    expect(text).toContain("not the severity");
    expect(text).toContain("Brand is weak off-site");
  });
});
