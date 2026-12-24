#!/usr/bin/env node
// Writes a label file (positives and negatives per finding id and URL) from the stored crawl rows.
// Usage: node scripts/benchmark/label-rows.mjs <pages.jsonl> > labels.json
// Each rule reads only the raw row, not the audit: a label must not come from the tool it scores.
// This is a rule-based label, not the hand review docs/BENCHMARK.md asks for; say so when publishing.
import { readFileSync } from "node:fs";

const THIN_WORDS = 300; // docs/SCORING.md and geo-audit THIN_CONTENT_WORDS

const rules = {
  // Main-content words when the crawler found them, else the page word count (docs/SCORING.md).
  "geo-thin-content": (row) => Number(row.signals?.main_word_count || row.word_count) < THIN_WORDS,
  "aio-h1-count": (row) => row.headings.filter((h) => h.level === 1).length !== 1,
  "aio-heading-skip": (row) => row.headings.some((h, i) => i > 0 && h.level - row.headings[i - 1].level > 1),
};

const rows = readFileSync(process.argv[2], "utf8")
  .split("\n")
  .filter(Boolean)
  .map((line) => JSON.parse(line))
  .filter((row) => Number(row.status) === 200);

// No static text and no rendering: unknown, not thin and not a heading error (docs/SCORING.md). Such pages get no label.
const unknown = (row) => row.rendered !== true && Number(row.word_count) === 0;

const labels = { positives: [], negatives: [] };
let skipped = 0;
for (const row of rows) {
  if (unknown(row)) {
    skipped += 1;
    continue;
  }
  for (const [id, holds] of Object.entries(rules)) {
    (holds(row) ? labels.positives : labels.negatives).push({ id, url: row.url });
  }
}
process.stderr.write(`unlabelled (no static text, not rendered): ${skipped} page(s)\n`);
process.stdout.write(`${JSON.stringify(labels, null, 2)}\n`);
