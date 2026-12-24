import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openStore, upsertSite, type Store } from "./db/store.js";
import { ingestBingLinks, ingestCommonCrawlRank, inboundLinkLines } from "./inbound.js";

const SITE_ID = "site-1";
const ORIGIN = "https://example.com";
let dir: string;
let store: Store;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "core-inbound-"));
  store = openStore(join(dir, "inbound.sqlite"));
  upsertSite(store, { id: SITE_ID, name: "Example", canonicalOrigin: ORIGIN, sitemapUrl: null, urlCap: 500, createdAt: "2026-11-05T09:00:00.000Z" });
});

afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const bing = (targets: unknown[], total_pages = 1) => `${JSON.stringify({ collected_at: "2026-11-05T10:00:00.000Z", site: `${ORIGIN}/`, total_pages, targets })}\n`;
const rank = (data: Record<string, unknown>) =>
  JSON.stringify({ ok: true, collectedAt: "2026-11-05T10:00:00.000Z", data: { domain: "example.com", release: "cc-main-2026-oct-nov-dec", found: true, harmonicRank: 1200, pageRankRank: 3400, hosts: 3, lastRankRead: 1200, complete: false, ...data } });
const text = () => inboundLinkLines(store, SITE_ID, ORIGIN).join("\n");

describe("inbound links", () => {
  it("says both sources were not checked", () => {
    expect(text()).toContain("- Bing inbound links: not checked.");
    expect(text()).toContain("- Common Crawl rank: not checked (opt-in).");
  });

  it("counts links and the other sites they come from, naming the evidence", () => {
    ingestBingLinks(store, SITE_ID, bing([
      { url: `${ORIGIN}/a`, count: 9, sources: [{ url: "https://one.example/x", anchor: "widgets" }, { url: "https://one.example/y", anchor: "Widgets" }, { url: "https://www.example.com/self", anchor: "home" }] },
      { url: `${ORIGIN}/b`, count: 2, sources: [{ url: "https://two.example/z", anchor: "" }] },
    ], 4));

    expect(text()).toContain("Bing Webmaster on 2026-11-05: 2 linked page(s), 11 link(s); 2 other site(s) in the sources read [observation ");
    expect(text()).toContain("Only result page 1 of 4 was read");
    expect(text()).toContain(`- ${ORIGIN}/a — 9 link(s); anchor texts: "widgets"`);
  });

  it("reports a rank, or how far the file was read when the domain was not met", () => {
    ingestCommonCrawlRank(store, SITE_ID, rank({}));
    expect(text()).toContain("harmonic centrality position 1,200, PageRank position 3,400 (release cc-main-2026-oct-nov-dec");

    ingestCommonCrawlRank(store, SITE_ID, rank({ found: null, harmonicRank: null, pageRankRank: null, lastRankRead: 25_000_000 }).replace("10:00:00", "11:00:00"));
    expect(text()).toContain("not among the first 25,000,000 ranks read");

    ingestCommonCrawlRank(store, SITE_ID, rank({ found: false, harmonicRank: null, pageRankRank: null }).replace("10:00:00", "12:00:00"));
    expect(text()).toContain("not in the graph");
  });
});
