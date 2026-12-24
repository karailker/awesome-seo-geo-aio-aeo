// Runs claude-seo's deterministic page checks on the demo pages and compares them with our demo labels.
// Usage: node scripts/benchmark/claude-seo.mjs <claude-seo checkout> [python that has its requirements]
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [checkout, python = "python3"] = process.argv.slice(2);
if (!checkout) {
  console.error("usage: node scripts/benchmark/claude-seo.mjs <claude-seo checkout> [python]");
  process.exit(2);
}
const demo = new URL("../../examples/demo-site/", import.meta.url).pathname;
const script = join(resolve(checkout), "scripts/page_checks.py");

const found = new Map(
  readdirSync(join(demo, "pages")).filter((f) => f.endsWith(".html")).map((f) => {
    const out = execFileSync(python, ["-I", script, "--file", join(demo, "pages", f), "--base-url", `https://demo.example/pages/${f}`], { encoding: "utf8" });
    return [`/pages/${f}`, new Set(JSON.parse(out).findings.map((x) => x.id))];
  }),
);

// Our id -> claude-seo check id. Labels that are missing here are site-level or need HTTP, which --file mode cannot test.
const SAME = {
  "technical-noindex": "noindex",
  "technical-viewport-missing": "missing-viewport",
  "technical-img-alt-missing": "images-missing-alt",
  "technical-og-missing": "missing-open-graph",
  "technical-description-missing": "missing-meta-description",
  "technical-first-image-lazy": "first-image-lazy-loaded",
  "technical-canonical-missing": "missing-canonical",
  "technical-title-short": "title-too-short",
  "geo-thin-content": "thin-content",
  "aeo-jsonld-syntax": "invalid-jsonld",
};
const CROSS_PAGE = ["technical-titles-shared"];

const labels = JSON.parse(readFileSync(join(demo, "expected.json"), "utf8"));
const tally = { hit: 0, miss: 0, "not run": 0 };
for (const l of [...labels.expectedFacts, ...labels.expectedFindings]) {
  const check = SAME[l.id];
  let result = "not run";
  if (CROSS_PAGE.includes(l.id)) result = "miss";
  else if (check && l.urlIncludes) result = found.get(l.urlIncludes)?.has(check) ? "hit" : "miss";
  else if (check) result = [...found.values()].filter((ids) => ids.has(check)).length >= l.affectedCount ? "hit" : "miss";
  tally[result] += 1;
  console.log(`${result.padEnd(8)} ${l.id}${l.urlIncludes ? `  ${l.urlIncludes}` : ""}`);
}
console.log(`\nfound ${tally.hit} of ${tally.hit + tally.miss} testable labels; ${tally["not run"]} not run`);
