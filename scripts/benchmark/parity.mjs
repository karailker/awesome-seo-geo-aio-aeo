// Parity with claude-seo's deterministic page checks: does our pipeline report what claude-seo reports on the same HTML?
// Usage: node scripts/benchmark/parity.mjs <claude-seo checkout> [python that has its requirements]
// Needs `pnpm -r build` and uv. No network: both tools read the pages from parity/pages.py.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const core = new URL("../../packages/core/dist/", import.meta.url);
const { openStore, upsertSite } = await import(new URL("db/store.js", core).href);
const { ingestCrawlJsonl } = await import(new URL("ingest/crawl.js", core).href);
const { deriveCrawlObservations } = await import(new URL("ingest/geo.js", core).href);
const { buildTechnicalAudit } = await import(new URL("report/technical-audit.js", core).href);
const { buildGeoAudit } = await import(new URL("report/geo-audit.js", core).href);

const [checkout, python = "python3"] = process.argv.slice(2);
if (!checkout) {
  console.error("usage: node scripts/benchmark/parity.mjs <claude-seo checkout> [python]");
  process.exit(2);
}

// claude-seo check id -> our fact or finding ids that report the same condition. null: left out on purpose.
const SAME = {
  "missing-title": ["technical-title-missing"], "title-too-long": ["technical-title-long"], "title-too-short": ["technical-title-short"],
  "missing-meta-description": ["technical-description-missing"], "meta-description-too-long": ["technical-description-long"],
  "duplicate-meta-tags": ["technical-duplicate-tags"], "missing-h1": ["technical-no-h1"], "multiple-h1": ["aio-h1-count"],
  "heading-level-skip": ["aio-heading-skip"], "missing-canonical": ["technical-canonical-missing"],
  "canonical-points-elsewhere": ["technical-canonical-differs"], "og-url-differs-from-canonical": ["technical-og-url-differs"],
  noindex: ["technical-noindex", "technical-noindex-other"], "noindex-header": ["technical-noindex", "technical-noindex-other"],
  nofollow: ["technical-nofollow"], "meta-refresh-redirect": ["technical-meta-refresh"], "hreflang-missing-self": ["technical-hreflang-self"],
  "missing-doctype": ["technical-doctype-missing"], "missing-charset": ["technical-charset-missing"], "charset-mismatch": ["technical-charset-mismatch"],
  "missing-lang": ["technical-lang-missing"], "missing-viewport": ["technical-viewport-missing"], "uses-frames": ["technical-frames"],
  "deprecated-html-tags": ["technical-deprecated-tags"], "placeholder-text": ["technical-placeholder-text"], "ai-directive-text": ["technical-ai-directive"],
  "images-missing-alt": ["technical-img-alt-missing"], "control-images-missing-alt": ["technical-img-alt-missing", "technical-links-no-text"],
  "decorative-images-missing-alt": ["technical-img-alt-missing"], "images-missing-dimensions": ["technical-img-dimensions-missing"],
  "first-image-lazy-loaded": ["technical-first-image-lazy"], "links-without-text": ["technical-links-no-text"],
  "generic-anchor-text": ["technical-anchor-generic"], "links-to-http": ["technical-links-http"], "mixed-content": ["technical-mixed-content"],
  "url-too-long": ["technical-url-hygiene"], "url-has-parameters": ["technical-url-params"], "url-uppercase": ["technical-url-hygiene"],
  "url-underscores": ["technical-url-hygiene"], "url-non-ascii": null, "url-double-slash": ["technical-url-double-slash"],
  "html-over-2mb": ["technical-html-large"], "deep-dom": ["technical-dom-deep"], "wide-dom-node": ["technical-dom-wide"],
  "missing-open-graph": ["technical-og-missing"], "missing-og-image": ["technical-og-missing"], "invalid-jsonld": ["aeo-jsonld-syntax"],
  "thin-content": ["geo-thin-content"], "title-not-reflected-in-content": ["technical-title-not-reflected"],
  "description-not-reflected-in-content": ["technical-description-not-reflected"],
};

const root = fileURLToPath(new URL("../../", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "parity-"));
const cases = execFileSync("uv", ["run", "--quiet", "--project", join(root, "mcp-servers/crawl"), "python", join(root, "scripts/benchmark/parity/pages.py")], {
  encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
}).trim().split("\n").map((line) => JSON.parse(line));

function ours(c, index) {
  const store = openStore(join(dir, `${index}.sqlite`));
  try {
    const origin = new URL(c.url).origin;
    upsertSite(store, { id: "s", name: "Parity", canonicalOrigin: origin, sitemapUrl: null, urlCap: 500, createdAt: "2026-11-05T09:00:00.000Z" });
    ingestCrawlJsonl(store, "s", JSON.stringify(c.record), null);
    deriveCrawlObservations(store, "s", "parity");
    const input = { siteId: "s", origin, runId: "parity" };
    return new Set([...buildTechnicalAudit(store, input).facts.map((f) => f.id), ...buildGeoAudit(store, input).findings.map((f) => f.id)]);
  } finally {
    store.close();
  }
}

function theirs(c) {
  const file = join(dir, "page.html");
  writeFileSync(file, c.html);
  const script = join(resolve(checkout), "scripts/page_checks.py");
  const out = execFileSync(python, ["-I", script, "--file", file, "--base-url", c.url, "--headers-json", JSON.stringify(c.headers)], { encoding: "utf8" });
  return new Set(JSON.parse(out).findings.map((f) => f.id));
}

const tally = { both: 0, "only claude-seo": 0, "only ours": 0, neither: 0, "left out": 0 };
const cleanFlags = { ours: [], claude: [] };
for (const [index, c] of cases.entries()) {
  const mine = ours(c, index);
  const claude = theirs(c);
  if (c.case === "clean") {
    cleanFlags.ours.push(...mine);
    cleanFlags.claude.push(...claude);
    continue;
  }
  const hitTheirs = claude.has(c.case);
  const hitOurs = (SAME[c.case] ?? []).some((id) => mine.has(id));
  const result = SAME[c.case] === null ? "left out" : hitTheirs && hitOurs ? "both" : hitTheirs ? "only claude-seo" : hitOurs ? "only ours" : "neither";
  tally[result] += 1;
  if (result !== "both") console.log(`${result.padEnd(16)} ${c.case} (${c.variant})`);
}
rmSync(dir, { recursive: true, force: true });
console.log(`\n${cases.length - 2} runs on defect pages (each with and without <main>):`, tally);
console.log("clean page flags:", cleanFlags);
process.exit(tally["only claude-seo"] + tally.neither > 0 || cleanFlags.ours.length > 0 ? 1 : 0);
