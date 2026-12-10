import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openStore, upsertSite, type Store } from "./db/store.js";
import { buildFixKit, writeFixKit, type FixFile } from "./fixes.js";
import { ingestCrawlJsonl } from "./ingest/crawl.js";
import { ingestSitemapJsonl } from "./ingest/sitemap.js";

const ORIGIN = "https://example.com";
const RUN = "fix-run";
const SIGNALS = { meta_robots: null, x_robots_tag: null, viewport: true, og: { title: true, description: true, image: true }, images: { total: 0, missing_alt: 0, missing_dimensions: 0 }, links: [] as string[] };

function record(path: string, over: Record<string, unknown> = {}, links: string[] = [], signals: Record<string, unknown> = {}): string {
  const url = `${ORIGIN}${path}`;
  return JSON.stringify({
    run_id: RUN, fetched_at: "2026-11-05T10:00:00.000Z", url, status: 200, final_url: url, redirect_chain: [],
    content_type: "text/html", title: `Title ${path}`, meta_description: `Description ${path}`, canonical: url, lang: "en", hreflang: [],
    headings: [{ level: 1, text: "H" }], word_count: 400, content_hash: `sha256:${path}`, structured_data: [], robots_allowed: true, raw_html_path: null, errors: [],
    signals: { ...SIGNALS, links: links.map((l) => `${ORIGIN}${l}`), ...signals }, ...over,
  });
}
const gone = (path: string, status = 404) => record(path, { status, title: null, meta_description: null, canonical: null, errors: [{ code: "HTTP_ERROR", message: `HTTP ${status}`, retryable: false }] });

//  /ok                clean
//  /no-desc           missing description
//  /dup-a, /dup-b     same title
//  /hidden            noindex and no description: needs no snippet
//  /blog/old-guide    404, /new/old-guide is the only live page with that slug
//  /old/shoes         404, two live pages /a/shoes and /b/shoes: no candidate
//  /private           noindex page listed in the sitemap
const LINES = [
  record("/ok", {}, ["/no-desc", "/blog/old-guide", "/old/shoes"]),
  record("/no-desc", { meta_description: null }),
  record("/dup-a", { title: "Same title" }),
  record("/dup-b", { title: "Same title" }),
  record("/hidden", { meta_description: null }, [], { meta_robots: "noindex" }),
  record("/private", {}, [], { meta_robots: "noindex, follow" }),
  record("/new/old-guide"),
  record("/a/shoes"),
  record("/b/shoes"),
  gone("/blog/old-guide"),
  gone("/old/shoes"),
  gone("/old/gone-for-good", 410),
];
const sitemap = ["/ok", "/private"].map((p) => JSON.stringify({ url: `${ORIGIN}${p}`, lastmod: null, run_id: "sm", sitemap_url: `${ORIGIN}/sitemap.xml`, collected_at: "2026-11-05T10:00:00.000Z" })).join("\n");

let dir: string;
let store: Store;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "core-fixes-"));
  store = openStore(join(dir, "f.sqlite"));
  upsertSite(store, { id: "s", name: "Example", canonicalOrigin: ORIGIN, sitemapUrl: null, urlCap: 500, createdAt: "2026-11-05T09:00:00.000Z" });
  ingestSitemapJsonl(store, "s", sitemap);
  ingestCrawlJsonl(store, "s", LINES.join("\n"), null);
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const kit = (gsc?: string[]) => buildFixKit(store, { siteId: "s", origin: ORIGIN, runIds: [RUN], gsc });
const file = (files: FixFile[], name: string) => (files.find((f) => f.name === name) as FixFile).content.trim().split("\n").map((l) => l.split(","));
const rowFor = (files: FixFile[], name: string, url: string) => file(files, name).find((r) => r[0] === `${ORIGIN}${url}`);

describe("fix kit metadata.csv", () => {
  it("lists a page with a missing description and leaves the proposals empty", () => {
    const row = rowFor(kit(), "metadata.csv", "/no-desc");

    expect(row?.[1]).toBe("missing description");
    expect(row?.slice(6, 8)).toEqual(["", ""]);
  });

  it("lists both pages that share a title", () => {
    const files = kit();

    expect(rowFor(files, "metadata.csv", "/dup-a")?.[1]).toBe("duplicate title (2 pages)");
    expect(rowFor(files, "metadata.csv", "/dup-b")?.[1]).toBe("duplicate title (2 pages)");
  });

  it("leaves out clean pages and noindex pages", () => {
    const urls = file(kit(), "metadata.csv").map((r) => r[0]);

    expect(urls).not.toContain(`${ORIGIN}/ok`);
    expect(urls).not.toContain(`${ORIGIN}/hidden`);
  });

  it("neutralises a title that a spreadsheet would run as a formula", () => {
    store.sqlite.prepare("UPDATE crawl_results SET title = '=HYPERLINK(1)' WHERE title = 'Title /no-desc'").run();

    const text = (kit().find((f) => f.name === "metadata.csv") as FixFile).content;

    expect(text).toContain("'=HYPERLINK(1)");
  });
});

describe("fix kit redirects.csv", () => {
  it("fills the candidate when exactly one live page has the same slug", () => {
    const row = rowFor(kit(), "redirects.csv", "/blog/old-guide");

    expect(row?.[5]).toBe(`${ORIGIN}/new/old-guide`);
    expect(row?.[6]).toBe("same slug");
    expect(row?.[7]).toBe("");
  });

  it("leaves the candidate empty when two live pages share the slug", () => {
    const row = rowFor(kit(), "redirects.csv", "/old/shoes");

    expect(row?.[5]).toBe("");
  });

  it("lists a 410 with no match and no candidate", () => {
    const row = rowFor(kit(), "redirects.csv", "/old/gone-for-good");

    expect(row?.[1]).toBe("410");
    expect(row?.[5]).toBe("");
  });

  it("names the linking pages and adds Search Console impressions only when given", () => {
    const gsc = [JSON.stringify({ dimensions: { page: `${ORIGIN}/blog/old-guide` }, impressions: 120 }), JSON.stringify({ dimensions: { page: `${ORIGIN}/blog/old-guide` }, impressions: 30 })].join("\n");

    const without = rowFor(kit(), "redirects.csv", "/blog/old-guide");
    const withGsc = rowFor(kit([gsc]), "redirects.csv", "/blog/old-guide");

    expect(without?.[2]).toBe("1");
    expect(without?.[3]).toBe(`${ORIGIN}/ok`);
    expect(without?.[4]).toBe("");
    expect(withGsc?.[4]).toBe("150");
  });

  it("proposes a prefix match only when exactly one page starts with the slug", () => {
    store.sqlite.prepare("UPDATE pages SET url = ? WHERE url = ?").run(`${ORIGIN}/new/old-guide-2026`, `${ORIGIN}/new/old-guide`);

    const row = rowFor(kit(), "redirects.csv", "/blog/old-guide");

    expect(row?.[5]).toBe(`${ORIGIN}/new/old-guide-2026`);
    expect(row?.[6]).toBe("slug prefix");
  });
});

describe("fix kit sitemap-problems.csv and broken-links.csv", () => {
  it("lists a noindex page that the sitemap lists", () => {
    const row = rowFor(kit(), "sitemap-problems.csv", "/private");

    expect(row?.[1]).toBe("noindex");
    expect(rowFor(kit(), "sitemap-problems.csv", "/ok")).toBeUndefined();
  });

  it("lists each broken link target with its source page", () => {
    const rows = file(kit(), "broken-links.csv");

    expect(rows).toContainEqual([`${ORIGIN}/blog/old-guide`, "404", `${ORIGIN}/ok`, expect.any(String)]);
  });

  it("explains every file in the README", () => {
    const readme = (kit().find((f) => f.name === "README.md") as FixFile).content;

    for (const name of ["metadata.csv", "redirects.csv", "sitemap-problems.csv", "broken-links.csv"]) expect(readme).toContain(name);
    expect(readme).toContain("Nothing was invented");
  });
});

describe("writeFixKit", () => {
  const files: FixFile[] = [{ name: "metadata.csv", content: "a\n", rows: 0 }];

  it("writes the files into a new directory inside the working directory", () => {
    const out = writeFixKit("kit", files, { cwd: dir });

    expect(readFileSync(join(out, "metadata.csv"), "utf8")).toBe("a\n");
  });

  it("refuses to overwrite an existing file without force", () => {
    mkdirSync(join(dir, "kit"));
    writeFileSync(join(dir, "kit", "metadata.csv"), "mine\n");

    expect(() => writeFixKit("kit", files, { cwd: dir })).toThrow(/Not overwriting metadata.csv/);
    expect(readFileSync(join(dir, "kit", "metadata.csv"), "utf8")).toBe("mine\n");
  });

  it("overwrites with force", () => {
    mkdirSync(join(dir, "kit"));
    writeFileSync(join(dir, "kit", "metadata.csv"), "mine\n");

    writeFixKit("kit", files, { cwd: dir, force: true });

    expect(readFileSync(join(dir, "kit", "metadata.csv"), "utf8")).toBe("a\n");
  });

  it("refuses a relative directory outside the working directory", () => {
    mkdirSync(join(dir, "work"));

    expect(() => writeFixKit("../escape", files, { cwd: join(dir, "work") })).toThrow(/outside the working directory/);
    expect(existsSync(join(dir, "escape"))).toBe(false);
  });

  it("refuses an absolute directory outside the working directory that is not empty", () => {
    mkdirSync(join(dir, "work"));
    mkdirSync(join(dir, "full"));
    writeFileSync(join(dir, "full", "x"), "x");

    expect(() => writeFixKit(join(dir, "full"), files, { cwd: join(dir, "work") })).toThrow(/not empty/);
  });

  it("accepts a new absolute directory outside the working directory", () => {
    mkdirSync(join(dir, "work"));

    const out = writeFixKit(join(dir, "elsewhere"), files, { cwd: join(dir, "work") });

    expect(existsSync(join(out, "metadata.csv"))).toBe(true);
  });
});
