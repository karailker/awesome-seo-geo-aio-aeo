import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openStore, upsertSite, type Store } from "./db/store.js";
import { ingestCrawlJsonl } from "./ingest/crawl.js";
import { buildTechnicalAudit } from "./report/technical-audit.js";
import { ingestTransportReport } from "./transport.js";

const ORIGIN = "https://example.com";
let dir: string;
let store: Store;

const line = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    run_id: "r", fetched_at: "2026-11-05T10:00:00.000Z", url: `${ORIGIN}/`, status: 200, final_url: `${ORIGIN}/`, redirect_chain: [],
    content_type: "text/html", title: "Real", meta_description: "d", canonical: `${ORIGIN}/`, lang: "tr", hreflang: [],
    headings: [{ level: 1, text: "H" }], word_count: 400, content_hash: "sha256:x", structured_data: [], robots_allowed: true,
    raw_html_path: null, errors: [], ...over,
  });

const transport = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    ok: true, collectedAt: "2026-11-05T10:00:00.000Z",
    data: {
      origin: ORIGIN,
      tls: { valid: true, expires: "2026-11-10T00:00:00+00:00", error: null },
      headers: { "strict-transport-security": null, "content-security-policy": "frame-ancestors 'none'", "x-content-type-options": "nosniff", "x-frame-options": null, "referrer-policy": null },
      httpToHttps: { status: 200, location: null, redirectsToHttps: false },
      alternateHost: { url: "https://www.example.com/", status: 200, location: null },
      ...over,
    },
  });

const audit = () => buildTechnicalAudit(store, { siteId: "s", origin: ORIGIN, runId: "r" });
const section = (report: string, heading: string) => report.split(`## ${heading}`)[1]?.split("\n## ")[0] ?? "";
const counts = (facts: { id: string; count: number }[]) => Object.fromEntries(facts.map((f) => [f.id, f.count]));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "core-transport-"));
  store = openStore(join(dir, "t.sqlite"));
  upsertSite(store, { id: "s", name: "Example", canonicalOrigin: ORIGIN, sitemapUrl: null, urlCap: 500, createdAt: "2026-11-05T09:00:00.000Z" });
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("transport check in the technical audit", () => {
  it("reports plain HTTP, two live hosts, an expiring certificate and missing headers, citing the observation", () => {
    ingestCrawlJsonl(store, "s", line(), null);
    const { observationId } = ingestTransportReport(store, "s", transport());

    const { report, facts } = audit();

    expect(counts(facts)).toMatchObject({
      "technical-http-not-redirected": 1, "technical-two-hosts": 1, "technical-tls-problem": 1, "technical-security-headers": 2,
    });
    const text = section(report, "Transport and security");
    expect(text).toContain("expires 2026-11-10");
    expect(text).toContain("strict-transport-security, referrer-policy");
    expect(text).not.toContain("x-frame-options"); // covered by CSP frame-ancestors
    expect(text).toContain(observationId);
  });

  it("reports unknown values as missing data and no check as not checked", () => {
    ingestCrawlJsonl(store, "s", line(), null);
    expect(section(audit().report, "Transport and security")).toContain("not checked");

    ingestTransportReport(store, "s", transport({ tls: { valid: null, expires: null, error: "TimeoutError" }, headers: null, httpToHttps: null, alternateHost: null }));
    const { report, facts } = audit();

    expect(section(report, "Missing data")).toContain("Transport check: unknown for certificate, security headers, HTTP redirect, alternate host");
    expect(facts.some((f) => f.id.startsWith("technical-tls") || f.id === "technical-security-headers")).toBe(false);
  });

  it("lists pages whose rendered values differ from the static HTML", () => {
    ingestCrawlJsonl(store, "s", line({ rendered: true, signals: { static: { title: "Loading", canonical: `${ORIGIN}/`, meta_robots: "noindex", word_count: 0 } } }), null);

    const { report, facts } = audit();

    expect(counts(facts)["technical-render-differs"]).toBe(1);
    expect(section(report, "Raw and rendered HTML")).toContain("title, meta robots, text (0 words static, 400 rendered)");
  });
});
