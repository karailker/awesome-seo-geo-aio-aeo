// End-to-end keyless check of examples/demo-site, the zero-config path: no seed, no migrate, no keys.
// Serves the fixture on localhost, finds the sitemap from the site root, crawls, ingests with the real CLI,
// and checks the audit against examples/demo-site/expected.json. The finding and fact sets must match exactly.
import { spawn, spawnSync, type SpawnSyncReturns } from "node:child_process";
import { createServer, type Server } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(__dirname, "../../..");
const SITE = join(ROOT, "examples/demo-site");
const CLI = join(ROOT, "packages/core/dist/cli.js");
const EXPECTED = JSON.parse(readFileSync(join(SITE, "expected.json"), "utf8")) as {
  expectedFacts: { id: string; urlIncludes: string; count: number }[];
  expectedFindings: { id: string; affectedCount: number }[];
  requiredMissing: string[];
  robotsBlockedUrlIncludes: string;
};

const CLEARED = [
  "GOOGLE_SERVICE_ACCOUNT_KEY_FILE",
  "GOOGLE_APPLICATION_CREDENTIALS",
  "BING_WEBMASTER_API_KEY",
  "YANDEX_METRICA_TOKEN",
  "YANDEX_WEBMASTER_TOKEN",
  "YANDEX_METRICA_COUNTER_ID",
  "PAGESPEED_API_KEY",
  "CRUX_API_KEY",
];

function pythonBin(): string {
  const candidates = [
    join(ROOT, "mcp-servers/crawl/.venv/bin/python"),
    join(ROOT, "mcp-servers/crawl/.venv/Scripts/python.exe"),
  ];
  const found = candidates.find((p) => existsSync(p));
  if (!found) throw new Error("crawl virtualenv python not found; run uv sync in mcp-servers/crawl");
  return found;
}

function listen(root: string): Promise<{ base: string; close: () => Promise<void> }> {
  const server: Server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    const file = path === "/" ? join(root, "index.html") : join(root, decodeURIComponent(path).replace(/^\//, ""));
    const inside = file === join(root, "index.html") || file.startsWith(root + sep);
    if (!inside || !existsSync(file) || path.endsWith("not-found.html")) {
      res.writeHead(404, { "content-type": "text/plain" }).end("not found");
      return;
    }
    let body = readFileSync(file);
    if (path === "/sitemap.xml") {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      body = Buffer.from(body.toString("utf8").replaceAll("__ORIGIN__", `http://127.0.0.1:${port}`));
    }
    const type = path.endsWith(".svg") ? "image/svg+xml" : path.endsWith(".xml") ? "application/xml" : path.endsWith(".txt") ? "text/plain" : "text/html; charset=utf-8";
    res.writeHead(200, { "content-type": type }).end(body);
  });
  return new Promise((done) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      done({
        base: `http://127.0.0.1:${port}`,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

function run(command: string, args: string[], env: NodeJS.ProcessEnv): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolvePromise) => {
    const child = spawn(command, args, { env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += String(chunk); });
    child.stderr.on("data", (chunk) => { stderr += String(chunk); });
    child.on("close", (status) => resolvePromise({ status, stdout, stderr }));
  });
}

const CRAWL_DRIVER = `
import json, os, sys
from pathlib import Path
import httpx
from crawl_server.sitemap import discover_origin
from crawl_server.fetch import crawl_pages
from crawl_server.access import check_access
base, data = sys.argv[1:]
os.environ["AWESOME_SEO_DATA_DIR"] = data
folder = Path(data)
folder.mkdir(parents=True, exist_ok=True)
with httpx.Client() as client:
    discovered = discover_origin(base + "/", folder / "sitemap.jsonl", 50, client)
    sys.stderr.write(json.dumps(discovered)[:4000] + chr(10))
    text = (folder / "sitemap.jsonl").read_text() if (folder / "sitemap.jsonl").exists() else ""
    urls = [json.loads(line)["url"] for line in text.splitlines() if line.strip()]
    crawled = crawl_pages(urls, folder / "crawl.jsonl", folder, client)
    access = check_access(base + "/", [base + "/"], client)
(folder / "access.json").write_text(json.dumps(access))
print(json.dumps({"ok": bool(discovered.get("ok")) and bool(crawled.get("ok")), "urls": len(urls)}))
`;

describe("demo site smoke", () => {
  it("audits the local fixture with no provider credentials", async () => {
    const dir = mkdtempSync(join(tmpdir(), "demo-smoke-"));
    const data = join(dir, "data");
    const db = join(dir, "demo.sqlite");
    const env = { ...process.env, AWESOME_SEO_DB: db, AWESOME_SEO_DATA_DIR: data, PYTHONPATH: join(ROOT, "mcp-servers/crawl/src") };
    for (const key of CLEARED) delete env[key];
    const site = await listen(SITE);
    try {
      const crawled = await run(pythonBin(), ["-c", CRAWL_DRIVER, site.base, data], env);
      expect(crawled.status, `${crawled.stderr}\n${crawled.stdout}`).toBe(0);
      expect(crawled.stdout, crawled.stderr).toContain('"urls": 10');
      const cli = (args: string[]): SpawnSyncReturns<string> => spawnSync("node", [CLI, ...args], { env, encoding: "utf8", cwd: dir });
      const sm = cli(["sitemap-ingest", "--origin", site.base, join(data, "sitemap.jsonl")]);
      expect(sm.status, sm.stderr + sm.stdout).toBe(0);
      const crawledIn = cli(["crawl-ingest", "--origin", site.base, join(data, "crawl.jsonl")]);
      expect(crawledIn.status, crawledIn.stderr).toBe(0);
      const jsonPath = join(dir, "audit.json");
      const audit = cli(["audit", "--origin", site.base, "--mode", "quick", "--access", join(data, "access.json"), "--json", jsonPath]);
      expect(audit.status, audit.stderr).toBe(0);
      const report = audit.stdout;
      const dataJson = JSON.parse(readFileSync(jsonPath, "utf8")) as {
        technical: { score: number | null; facts: { id: string; count: number }[] };
        findings: { id: string; affectedCount: number }[];
        missing: { text: string }[];
      };
      expect(typeof dataJson.technical.score).toBe("number");
      expect(report).toContain("Project-defined");
      expect(report).toContain(EXPECTED.robotsBlockedUrlIncludes);
      expect(report.toLowerCase()).toContain("robots-blocked");
      const factCounts = new Map(dataJson.technical.facts.filter((f) => f.count > 0).map((f) => [f.id, f.count]));
      expect([...factCounts.keys()].sort(), "facts").toEqual(EXPECTED.expectedFacts.map((f) => f.id).sort());
      for (const fact of EXPECTED.expectedFacts) {
        expect(factCounts.get(fact.id), fact.id).toBe(fact.count);
        expect(report, fact.id).toContain(fact.urlIncludes);
      }
      const findingCounts = new Map(dataJson.findings.map((f) => [f.id, f.affectedCount]));
      expect([...findingCounts.keys()].sort(), "findings").toEqual(EXPECTED.expectedFindings.map((f) => f.id).sort());
      for (const finding of EXPECTED.expectedFindings) {
        expect(findingCounts.get(finding.id), finding.id).toBe(finding.affectedCount);
      }
      const missing = dataJson.missing.map((m) => m.text).join("\n");
      for (const source of EXPECTED.requiredMissing) expect(missing, source).toContain(source);
    } finally {
      await site.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 180_000);
});
