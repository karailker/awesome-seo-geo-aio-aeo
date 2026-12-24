#!/usr/bin/env node
// Weekly project metrics, run by hand by the owner: corepack pnpm metrics
// Appends one dated row to data/metrics.csv (gitignored) and prints it. Read-only GETs to GitHub (through gh) and npm;
// nothing is sent anywhere else. A source that fails is written as "missing", never as 0.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(import.meta.dirname, "..");
const OWNER = "karailker";
const REPO = `${OWNER}/awesome-seo-geo-aio-aeo`;
// Endpoint and scoped names checked on 2026-12-24: https://github.com/npm/registry/blob/main/docs/download-counts.md
const NPM_URL = "https://api.npmjs.org/downloads/point/last-week/@karailker/awesome-seo-core";

export const COLUMNS = ["date", "stars", "npm_downloads_7d", "npm_week_end", "issues_by_others", "benchmark_precision"];

function count(value, name) {
  if (!Number.isInteger(value) || value < 0) throw new Error(`${name} is not a count: ${JSON.stringify(value)}`);
  return value;
}

export const parseStars = (repo) => count(repo.stargazers_count, "stargazers_count");

export function parseDownloads(body) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(body.end)) throw new Error("npm answer has no end date");
  return { downloads: count(body.downloads, "downloads"), weekEnd: body.end };
}

/** Counts issues by people. `lines` has one JSON object per issue; GitHub's issues endpoint also lists pull requests. */
export function countOutsideIssues(lines, owner) {
  return lines
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .filter((i) => !i.pull_request && i.type !== "Bot" && i.login?.toLowerCase() !== owner.toLowerCase()).length;
}

/** Precision over all ids in the "ours" block that `score.mjs --rows` prints: true positives / everything flagged. */
export function parsePrecision(output) {
  const ours = output.match(/^ours\n((?: {2}.*(?:\n|$))+)/m)?.[1] ?? "";
  const rows = [...ours.matchAll(/ tp (\d+) {2}fp (\d+) /g)];
  const sum = (group) => rows.reduce((total, row) => total + Number(row[group]), 0);
  const flagged = sum(1) + sum(2);
  if (flagged === 0) throw new Error("no scored findings in the benchmark output");
  return (sum(1) / flagged).toFixed(3);
}

export const buildRow = (values) => COLUMNS.map((column) => values[column] ?? "missing").join(",");

const run = (cmd, args) => execFileSync(cmd, args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 60_000 });

async function attempt(source, read) {
  try {
    return await read();
  } catch (err) {
    console.error(`${source}: missing (${String(err.message).split("\n")[0]})`);
    return undefined;
  }
}

async function main() {
  const stars = await attempt("stars", () => parseStars(JSON.parse(run("gh", ["api", `repos/${REPO}`]))));
  const issues = await attempt("issues", () =>
    countOutsideIssues(
      run("gh", ["api", "--paginate", `repos/${REPO}/issues?state=all&per_page=100`, "--jq", '.[] | {login: .user.login, type: .user.type, pull_request: has("pull_request")}']),
      OWNER,
    ));
  const npm = await attempt("npm downloads", async () => {
    const res = await fetch(NPM_URL, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return parseDownloads(await res.json());
  });
  const precision = await attempt("benchmark precision", () =>
    parsePrecision(run(process.execPath, ["scripts/benchmark/score.mjs", "--rows", "docs/benchmark/iana/technical-checks.json"])));

  const header = COLUMNS.join(",");
  const row = buildRow({
    date: new Date().toISOString().slice(0, 10),
    stars,
    npm_downloads_7d: npm?.downloads,
    npm_week_end: npm?.weekEnd,
    issues_by_others: issues,
    benchmark_precision: precision,
  });
  const file = join(ROOT, "data/metrics.csv");
  mkdirSync(join(ROOT, "data"), { recursive: true });
  appendFileSync(file, existsSync(file) ? `${row}\n` : `${header}\n${row}\n`);
  console.log(`${header}\n${row}`);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
