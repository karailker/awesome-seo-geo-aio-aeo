import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bingDate } from "./bing.js";
import { inboundLinks, pageStats, searchStats, submitUrl, urlInfo } from "./tools.js";

const live = JSON.parse(readFileSync(new URL("../tests/fixtures/bing-live.json", import.meta.url), "utf8"));
const KEY = "bing-test-key-value-0001";
const env = { BING_WEBMASTER_API_KEY: KEY } as NodeJS.ProcessEnv;

// Serves recorded responses by method name; the key must be in the query, not in the URL path.
function fake(map: Record<string, unknown>, status = 200) {
  const calls: string[] = [];
  const impl = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    calls.push(url.toString());
    const method = url.pathname.split("/").pop() ?? "";
    if (status !== 200) return new Response("{}", { status });
    if (!(method in map)) return new Response("{}", { status: 404 });
    return new Response(JSON.stringify({ d: map[method] }), { status: 200 });
  }) as typeof fetch;
  return { impl, calls };
}

describe("Bing dates", () => {
  it("converts the /Date(ms)/ form to a UTC calendar date", () => {
    expect(bingDate("/Date(1793577600000)/")).toBe("2026-11-02");
    expect(() => bingDate("2026-11-01")).toThrow(/Unexpected date format/);
  });
});

describe("Bing tools", () => {
  it("returns daily rank and traffic rows sorted by date, limited to the range", async () => {
    const { impl } = fake({ GetRankAndTrafficStats: [
      { __type: "x", Date: "/Date(1793577600000)/", Impressions: 5, Clicks: 1 },
      { __type: "x", Date: "/Date(1793491200000)/", Impressions: 7, Clicks: 2 },
    ] });

    const all = await searchStats({ site: "https://example.com/" }, env, impl);
    const one = await searchStats({ site: "https://example.com/", start_date: "2026-11-02", end_date: "2026-11-02" }, env, impl);

    expect((all.data as { rows: { date: string }[] }).rows.map((x) => x.date)).toEqual(["2026-11-01", "2026-11-02"]);
    expect((one.data as { rows: { date: string }[] }).rows.map((x) => x.date)).toEqual(["2026-11-02"]);
  });

  it("sends the key as a query parameter, and never includes it in errors", async () => {
    const { impl, calls } = fake({}, 403);

    const r = await searchStats({ site: "https://example.com/" }, env, impl);

    expect(calls[0]).toContain(`apikey=${KEY}`);
    expect(r.errors[0]?.code).toBe("PERMISSION_DENIED");
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  it("reports a missing key without a request", async () => {
    const { impl, calls } = fake({});

    const r = await pageStats({ site: "https://example.com/" }, {} as NodeJS.ProcessEnv, impl);

    expect(r.errors[0]?.code).toBe("AUTH_MISSING");
    expect(calls).toHaveLength(0);
  });

  it("maps recorded page stats with page URLs and the observed period", async () => {
    const { impl } = fake({ GetPageStats: live.page_stats });

    const r = await pageStats({ site: "https://example.com/" }, env, impl);

    const d = r.data as { rows: { page: string; impressions: number }[]; period: { start: string; end: string } };
    expect(d.rows[0]?.page).toBe("https://www.example.com/");
    expect(d.period.start <= d.period.end).toBe(true);
  });

  it("returns URL info with dates converted", async () => {
    const { impl } = fake({ GetUrlInfo: live.url_info });

    const r = await urlInfo({ site: "https://example.com/", url: "https://www.example.com/" }, env, impl);

    const info = (r.data as { info: Record<string, unknown> }).info;
    expect(info).not.toHaveProperty("__type");
    expect(info.Url).toBe(live.url_info.Url);
  });

  it("rejects a non-http site before any request", async () => {
    const { impl, calls } = fake({});

    const r = await searchStats({ site: "file:///etc/passwd" }, env, impl);

    expect(r.errors[0]?.code).toBe("INVALID_INPUT");
    expect(calls).toHaveLength(0);
  });

  it("writes page JSONL under the data directory", async () => {
    const data = mkdtempSync(join(tmpdir(), "bing-"));
    const { impl } = fake({ GetPageStats: live.page_stats });
    const prev = process.env.AWESOME_SEO_DATA_DIR;
    process.env.AWESOME_SEO_DATA_DIR = data;
    try {
      const r = await pageStats({ site: "https://example.com/", output_path: "bing/pages.jsonl" }, { ...env, AWESOME_SEO_DATA_DIR: data }, impl);
      expect(r.ok).toBe(true);
      const line = JSON.parse(readFileSync(join(data, "bing", "pages.jsonl"), "utf8").split("\n")[0] as string);
      expect(line.dimensions.page).toBe("https://www.example.com/");
      expect(line.metrics).toHaveProperty("impressions");
    } finally {
      process.env.AWESOME_SEO_DATA_DIR = prev;
      rmSync(data, { recursive: true, force: true });
    }
  });

  it("submits a URL through SubmitUrl with the site and URL as parameters", async () => {
    const calls: string[] = [];
    const methods: string[] = [];
    const bodies: (string | null)[] = [];
    const impl = (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push(String(input));
      methods.push(init?.method ?? "GET");
      bodies.push(typeof init?.body === "string" ? init.body : null);
      return new Response(JSON.stringify({ d: true }), { status: 200 });
    }) as typeof fetch;

    const r = await submitUrl({ site: "https://example.com/", url: "https://www.example.com/kare" }, env, impl);

    expect(calls[0]).toContain("/SubmitUrl?");
    expect(calls[0]).toContain(`apikey=${KEY}`);
    expect(methods[0]).toBe("POST");
    expect(JSON.parse(bodies[0] ?? "{}")).toEqual({ siteUrl: "https://example.com/", url: "https://www.example.com/kare" });
    expect(r).toMatchObject({ ok: true, data: { submitted: true } });
  });

  // What the live API returns for an accepted URL (12 calls on 2026-12-08, quota reduced by 12).
  it("treats HTTP 200 with a null result as accepted", async () => {
    const impl = (async () => new Response(JSON.stringify({ d: null }), { status: 200 })) as typeof fetch;

    const r = await submitUrl({ site: "https://example.com/", url: "https://example.com/a" }, env, impl);

    expect(r).toMatchObject({ ok: true, data: { submitted: true } });
  });
});

describe("Bing inbound links", () => {
  const site = "https://example.com/";

  it("reads the linked pages and the sources of the most linked ones into one JSONL line", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bing-links-"));
    const { impl, calls } = fake({
      GetLinkCounts: { Links: [{ Url: `${site}a`, Count: 2 }, { Url: `${site}b`, Count: 9 }], TotalPages: 3 },
      GetUrlLinks: { Details: [{ Url: "https://other.example/x", AnchorText: "widgets" }], TotalPages: 1 },
    });

    const r = await inboundLinks({ site, output_path: "bing/links.jsonl", max_targets: 1 }, { ...env, AWESOME_SEO_DATA_DIR: dir }, impl);

    const line = JSON.parse(readFileSync(join(dir, "bing/links.jsonl"), "utf8").trim()) as Record<string, unknown>;
    expect(line).toMatchObject({ site, total_pages: 3, targets: [{ url: `${site}b`, count: 9, sources: [{ url: "https://other.example/x", anchor: "widgets" }] }, { url: `${site}a`, count: 2, sources: null }] });
    expect(calls.filter((c) => c.includes("GetUrlLinks"))).toHaveLength(1);
    expect(r.ok).toBe(true);
    expect(r.warnings.join(" ")).toContain("1 of 3");
    rmSync(dir, { recursive: true, force: true });
  });

  it("writes an empty result when Bing knows no links, and needs the key", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bing-links-"));
    const { impl } = fake({ GetLinkCounts: { Links: [], TotalPages: 0 } });

    await inboundLinks({ site, output_path: "bing/links.jsonl" }, { ...env, AWESOME_SEO_DATA_DIR: dir }, impl);
    const missing = await inboundLinks({ site }, {} as NodeJS.ProcessEnv, impl);

    expect(JSON.parse(readFileSync(join(dir, "bing/links.jsonl"), "utf8").trim())).toMatchObject({ total_pages: 0, targets: [] });
    expect(missing.errors[0]?.code).toBe("AUTH_MISSING");
    rmSync(dir, { recursive: true, force: true });
  });
});
