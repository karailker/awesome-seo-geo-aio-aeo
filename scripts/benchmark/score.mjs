#!/usr/bin/env node
// Scores hand labels against audit-data.json. Local hosts only.
// ponytail: one process, no public crawl. Add a public mode only after docs/BENCHMARK.md is accepted.
import { readFileSync } from "node:fs";

const LOCAL = new Set(["127.0.0.1", "localhost", "demo.local", "example.com"]);

function hostOf(url) {
  if (url === "SITE") return "demo.local";
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function scoreLabels(labels, findings) {
  for (const row of [...labels.positives, ...labels.negatives]) {
    if (!LOCAL.has(hostOf(row.url))) {
      throw new Error(`Refusing non-local URL ${row.url}. Public runs wait on docs/BENCHMARK.md.`);
    }
  }
  const got = new Set(findings.map((f) => `${f.id}\t${f.url ?? "SITE"}`));
  const byId = new Map();
  const bucket = (id) => byId.get(id) ?? byId.set(id, { tp: 0, fp: 0, fn: 0 }).get(id);
  // Exact (id, url) match only. A finding on one page must not count for a label on another.
  for (const row of labels.positives) {
    const hit = got.has(`${row.id}\t${row.url}`);
    bucket(row.id)[hit ? "tp" : "fn"] += 1;
  }
  for (const row of labels.negatives) {
    if (got.has(`${row.id}\t${row.url}`)) bucket(row.id).fp += 1;
  }
  const categories = [];
  for (const [id, n] of byId) {
    const precision = n.tp + n.fp === 0 ? null : n.tp / (n.tp + n.fp);
    const recall = n.tp + n.fn === 0 ? null : n.tp / (n.tp + n.fn);
    categories.push({ id, ...n, precision, recall });
  }
  return categories;
}

function demo() {
  const categories = scoreLabels(
    { positives: [{ id: "technical-noindex", url: "http://demo.local/a" }], negatives: [{ id: "technical-noindex", url: "http://demo.local/b" }] },
    [{ id: "technical-noindex", url: "http://demo.local/a" }, { id: "technical-noindex", url: "http://demo.local/b" }],
  );
  if (categories[0]?.tp !== 1 || categories[0]?.fp !== 1 || categories[0]?.precision !== 0.5) {
    throw new Error(`score self-check failed: ${JSON.stringify(categories)}`);
  }
  const crossPage = scoreLabels(
    { positives: [{ id: "technical-noindex", url: "http://demo.local/a" }], negatives: [] },
    [{ id: "technical-noindex", url: "http://demo.local/b" }],
  );
  if (crossPage[0]?.tp !== 0 || crossPage[0]?.fn !== 1) {
    throw new Error(`score cross-page self-check failed: ${JSON.stringify(crossPage)}`);
  }
  let refused = false;
  try {
    scoreLabels({ positives: [{ id: "x", url: "https://example.org/a" }], negatives: [] }, []);
  } catch {
    refused = true;
  }
  if (!refused) throw new Error("public URL was accepted");
}


function demoBenchmark() {
  const root = new URL("../../", import.meta.url);
  const expected = JSON.parse(readFileSync(new URL("examples/demo-site/expected.json", root), "utf8"));
  const audit = JSON.parse(readFileSync(new URL("examples/reports/audit-data.json", root), "utf8"));
  const report = readFileSync(new URL("examples/reports/quick.md", root), "utf8");
  const origin = "http://demo.local";
  const positives = [
    ...expected.expectedFacts.map((row) => ({ id: row.id, url: origin + row.urlIncludes })),
    ...expected.expectedFindings.map((row) => ({ id: row.id, url: "SITE" })),
  ];
  const facts = new Set((audit.technical?.facts ?? []).filter((fact) => fact.count > 0).map((fact) => fact.id));
  const findingIds = new Set((audit.findings ?? []).map((finding) => finding.id));
  const findings = [];
  for (const row of expected.expectedFacts) {
    if (facts.has(row.id) && report.includes(row.urlIncludes)) findings.push({ id: row.id, url: origin + row.urlIncludes });
  }
  for (const row of expected.expectedFindings) {
    if (findingIds.has(row.id)) findings.push({ id: row.id, url: "SITE" });
  }
  const categories = scoreLabels({ positives, negatives: [] }, findings);
  const bad = categories.filter((row) => row.precision !== 1 || row.recall !== 1);
  if (bad.length || categories.length !== positives.length) {
    throw new Error(`demo benchmark missed a label: ${JSON.stringify(categories)}`);
  }
  for (const row of categories) {
    console.log(`${row.id}  tp ${row.tp}  fp ${row.fp}  fn ${row.fn}  precision ${row.precision.toFixed(2)}  recall ${row.recall.toFixed(2)}`);
  }
}

if (process.argv.includes("--demo")) {
  demoBenchmark();
} else if (process.argv.includes("--self")) {
  demo();
  console.log("score self-check ok");
} else if (process.argv.length >= 4) {
  const labels = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const audit = JSON.parse(readFileSync(process.argv[3], "utf8"));
  const perUrl = [...labels.positives, ...labels.negatives].filter((row) => row.url !== "SITE");
  if (perUrl.length) {
    throw new Error(`${perUrl.length} per-URL label(s) need per-URL findings, and audit-data.json has none yet. Label site-level findings only, or add a per-URL export first.`);
  }
  const findings = [
    ...(audit.findings ?? []).map((f) => ({ id: f.id, url: "SITE" })),
    ...(audit.technical?.facts ?? []).filter((f) => f.count > 0).map((f) => ({ id: f.id, url: "SITE" })),
  ];
  console.log(JSON.stringify(scoreLabels(labels, findings), null, 2));
} else {
  console.error("Usage: node scripts/benchmark/score.mjs --self");
  console.error("       node scripts/benchmark/score.mjs --demo");
  console.error("       node scripts/benchmark/score.mjs labels.json audit-data.json");
  process.exit(1);
}
