import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openStore, upsertSite, type Store } from "./db/store.js";
import { ingestImageReport } from "./images.js";
import { ingestCrawlJsonl } from "./ingest/crawl.js";
import { buildTechnicalAudit } from "./report/technical-audit.js";

const SITE_ID = "site-1";
const ORIGIN = "https://example.com";
const RUN = "img-run";
const image = (name: string, over: Record<string, unknown> = {}) => ({ src: `${ORIGIN}/${name}`, width: "800", height: "600", loading: null, alt: "A boat", modern: false, ...over });

const page = (path: string, list: unknown[] | undefined) =>
  JSON.stringify({
    run_id: RUN, fetched_at: "2026-11-05T10:00:00.000Z", url: ORIGIN + path, status: 200, final_url: ORIGIN + path, redirect_chain: [],
    content_type: "text/html", title: `Title ${path}`, meta_description: null, canonical: ORIGIN + path, lang: "tr", hreflang: [],
    headings: [{ level: 1, text: "H" }], word_count: 400, content_hash: "sha256:x", structured_data: [], jsonld_syntax_errors: 0,
    robots_allowed: true, raw_html_path: null, errors: [],
    signals: list === undefined ? {} : { images: { total: list.length, missing_alt: 0, missing_dimensions: 0, list } },
  });

const report = (images: unknown[]) =>
  JSON.stringify({ collectedAt: "2026-11-05T10:05:00.000Z", data: { found: images.length + 1, images, skipped: [{ url: `${ORIGIN}/x.jpg`, reason: "image cap" }] } });
const answer = (name: string, bytes: number | null, contentType: string, status = 200) => ({ url: `${ORIGIN}/${name}`, status, bytes, contentType });

let dir: string;
let store: Store;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "core-img-"));
  store = openStore(join(dir, "img.sqlite"));
  upsertSite(store, { id: SITE_ID, name: "Example", canonicalOrigin: ORIGIN, sitemapUrl: null, urlCap: 500, createdAt: "2026-11-05T09:00:00.000Z" });
});

afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const audit = () => buildTechnicalAudit(store, { siteId: SITE_ID, origin: ORIGIN, runId: RUN });
const counts = () => Object.fromEntries(audit().facts.map((f) => [f.id, f.count]));

describe("image facts", () => {
  beforeEach(() => {
    ingestCrawlJsonl(store, SITE_ID, [
      page("/a", [image("big.jpg"), image("old.png"), image("modern.png", { modern: true }), image("gone.jpg"), image("IMG_2041.jpg", { alt: "IMG_2041.jpg" }), image("t.gif", { width: "1", height: "1", alt: "t.gif" })]),
      page("/b", [image("big.jpg"), image("logo.png", { alt: "logo" }), image("site-hero_2.webp", { alt: "site-hero_2" })]),
    ].join("\n"), null);
    ingestImageReport(store, SITE_ID, report([
      answer("big.jpg", 350_000, "image/jpeg"), answer("old.png", 80_000, "image/png"), answer("modern.png", 80_000, "image/png"),
      answer("gone.jpg", null, "text/html", 404), answer("logo.png", 4_000, "image/png"), answer("t.gif", 90_000, "image/gif"),
    ]));
  });

  it("counts each image once: large, old format without an alternative, gone, and file-name alt text", () => {
    expect(counts()).toMatchObject({
      "technical-img-large": 1,
      "technical-img-legacy": 2, // big.jpg and old.png
      "technical-img-broken": 1,
      "technical-img-alt-filename": 2, // IMG_2041.jpg and site-hero_2, not "logo" and not the tracking pixel
    });
  });

  it("names the image, its size and the pages, and says how much was checked", () => {
    const { report: text, facts } = audit();

    expect(text).toContain("## Images");
    expect(text).toMatch(/- https:\/\/example\.com\/big\.jpg — 350,000 bytes \(image\/jpeg\), on 2 page\(s\)/);
    expect(text).toContain("Image check: 6 of 7 image URL(s) answered");
    expect(text).toContain("1 image URL(s) were not checked (image cap 1)");
    expect(facts.find((f) => f.id === "technical-img-large")?.evidenceIds?.length).toBe(3); // the two page rows and the observation
  });
});

describe("without image data", () => {
  it("says sizes and formats were not checked", () => {
    ingestCrawlJsonl(store, SITE_ID, page("/a", [image("big.jpg")]), null);

    expect(audit().report).toContain("Image sizes, formats and broken images were not checked (no image result given).");
    expect(counts()["technical-img-large"]).toBeUndefined();
  });

  it("says an older crawler listed no images", () => {
    ingestCrawlJsonl(store, SITE_ID, page("/a", undefined), null);

    expect(audit().report).toContain("1 page(s) were crawled by an older crawler: their images are not listed.");
  });
});
