#!/usr/bin/env node
// Regenerates examples/reports from the local demo site. No public network.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = join(ROOT, "examples/demo-site");
const OUT = join(ROOT, "examples/reports");
const PORT = 4179;
const CLI = join(ROOT, "packages/core/dist/cli.js");

function pythonBin() {
  const candidates = [
    join(ROOT, "mcp-servers/crawl/.venv/bin/python"),
    join(ROOT, "mcp-servers/crawl/.venv/Scripts/python.exe"),
  ];
  const found = candidates.find((p) => existsSync(p));
  if (!found) throw new Error("crawl virtualenv missing; run uv sync in mcp-servers/crawl");
  return found;
}

function listen() {
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    const file = path === "/" ? join(SITE, "index.html") : join(SITE, decodeURIComponent(path).replace(/^\//, ""));
    const inside = file === join(SITE, "index.html") || file.startsWith(SITE + sep);
    if (!inside || !existsSync(file) || path.endsWith("not-found.html")) {
      res.writeHead(404).end("not found");
      return;
    }
    let body = readFileSync(file);
    if (path === "/sitemap.xml") {
      body = Buffer.from(body.toString("utf8").replaceAll("__ORIGIN__", `http://127.0.0.1:${PORT}`));
    }
    const type = path.endsWith(".svg") ? "image/svg+xml" : path.endsWith(".xml") ? "application/xml" : path.endsWith(".txt") ? "text/plain" : "text/html; charset=utf-8";
    res.writeHead(200, { "content-type": type }).end(body);
  });
  return new Promise((ok, fail) => {
    server.once("error", fail);
    server.listen(PORT, "127.0.0.1", () => ok(server));
  });
}


function run(command, args, env) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += String(chunk); });
    child.stderr.on("data", (chunk) => { stderr += String(chunk); });
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

function stabilize(text) {
  const evidence = new Map();
  return text
    .replaceAll(/http:\/\/127\.0\.0\.1:\d+/g, "http://demo.local")
    .replaceAll(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|\+\d{2}:\d{2})/g, "2026-12-12T00:00:00.000Z")
    .replaceAll(/\d{4}-\d{2}-\d{2}T\d{6}Z-[0-9a-f]{4}/g, "run-demo")
    .replaceAll(/\[row [0-9a-f-]{36}\]/g, "[row]")
    // Observation ids (hashes) and crawl row ids (random UUIDs) are numbered by first appearance.
    .replaceAll(/\b(?:[0-9a-f]{64}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\b/g, (hash) => {
      if (!evidence.has(hash)) evidence.set(hash, "evidence-" + (evidence.size + 1));
      return evidence.get(hash);
    });
}

const DRIVER = `
import json, os, sys
from pathlib import Path
import httpx
from crawl_server.sitemap import discover_sitemap
from crawl_server.fetch import crawl_pages
from crawl_server.access import check_access
base, data = sys.argv[1:]
os.environ["AWESOME_SEO_DATA_DIR"] = data
folder = Path(data)
folder.mkdir(parents=True, exist_ok=True)
with httpx.Client() as client:
    discovered = discover_sitemap(base + "/sitemap.xml", folder / "sitemap.jsonl", 50, client)
    text = (folder / "sitemap.jsonl").read_text() if (folder / "sitemap.jsonl").exists() else ""
    urls = [json.loads(line)["url"] for line in text.splitlines() if line.strip()]
    crawled = crawl_pages(urls, folder / "crawl.jsonl", folder, client)
    access = check_access(base + "/", [base + "/"], client)
(folder / "access.json").write_text(json.dumps(access))
print(json.dumps({"ok": bool(discovered.get("ok")) and bool(crawled.get("ok")), "urls": len(urls), "discover": {"ok": discovered.get("ok"), "errors": discovered.get("errors")}}))
`;

if (process.argv.includes("--serve")) {
  const server = await listen();
  console.log(`demo site http://127.0.0.1:${PORT}`);
  await new Promise((resolve) => server.on("close", resolve));
} else {
  const server = await listen();
  const data = join(ROOT, "data/examples-run");
  mkdirSync(data, { recursive: true });
  const env = { ...process.env, AWESOME_SEO_DB: join(data, "demo.sqlite"), AWESOME_SEO_DATA_DIR: data, PYTHONPATH: join(ROOT, "mcp-servers/crawl/src") };
  for (const key of ["GOOGLE_SERVICE_ACCOUNT_KEY_FILE", "GOOGLE_APPLICATION_CREDENTIALS", "BING_WEBMASTER_API_KEY", "YANDEX_METRICA_TOKEN", "YANDEX_WEBMASTER_TOKEN", "YANDEX_METRICA_COUNTER_ID", "PAGESPEED_API_KEY", "CRUX_API_KEY"]) delete env[key];
  try {
    const origin = `http://127.0.0.1:${PORT}`;
    const crawled = await run(pythonBin(), ["-c", DRIVER, origin, data], env);
    if (crawled.status !== 0 || !crawled.stdout.includes("\"urls\": 10")) throw new Error(crawled.stdout + "\n" + crawled.stderr);
    const cli = (args) => run("node", [CLI, ...args], env);
    for (const args of [
      ["sitemap-ingest", "--origin", origin, join(data, "sitemap.jsonl")],
      ["crawl-ingest", "--origin", origin, join(data, "crawl.jsonl")],
    ]) {
      const result = await cli(args);
      if (result.status !== 0) throw new Error(result.stderr || result.stdout);
    }
    mkdirSync(OUT, { recursive: true });
    for (const mode of ["quick", "deep"]) {
      const jsonPath = join(data, `${mode}.json`);
      const audit = await cli(["audit", "--origin", origin, "--mode", mode, "--access", join(data, "access.json"), "--json", jsonPath]);
      if (audit.status !== 0) throw new Error(audit.stderr);
      writeFileSync(join(OUT, `${mode}.md`), stabilize(audit.stdout));
      if (mode === "quick") writeFileSync(join(OUT, "audit-data.json"), stabilize(readFileSync(jsonPath, "utf8")) + "\n");
    }
    console.log(`wrote ${OUT}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}
