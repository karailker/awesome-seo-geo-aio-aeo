// Parsing and row building of scripts/metrics.mjs, on made-up answers. No network.
import { describe, expect, it } from "vitest";
import { buildRow, COLUMNS, countOutsideIssues, parseDownloads, parsePrecision, parseStars } from "../../../scripts/metrics.mjs";

describe("weekly metrics row", () => {
  it("writes a failed source as missing and keeps a real zero", () => {
    expect(COLUMNS.join(",")).toBe("date,stars,npm_downloads_7d,npm_week_end,issues_by_others,benchmark_precision");
    expect(buildRow({ date: "2026-01-05", stars: 0, issues_by_others: 2 })).toBe("2026-01-05,0,missing,missing,2,missing");
  });

  it("rejects an answer without the number instead of reading it as 0", () => {
    expect(() => parseStars({ message: "Not Found" })).toThrow("stargazers_count");
    expect(() => parseDownloads({ error: "package not found" })).toThrow();
    expect(() => parseDownloads({ end: "2026-01-04" })).toThrow("downloads");
    expect(parseDownloads({ downloads: 12, start: "2025-12-29", end: "2026-01-04" })).toEqual({ downloads: 12, weekEnd: "2026-01-04" });
  });

  it("counts issues by other people, not the owner, bots or pull requests", () => {
    const lines = [
      { login: "reader", type: "User", pull_request: false },
      { login: "reader", type: "User", pull_request: true },
      { login: "Owner", type: "User", pull_request: false },
      { login: "helper[bot]", type: "Bot", pull_request: false },
    ].map((i) => JSON.stringify(i)).join("\n");

    expect(countOutsideIssues(`${lines}\n`, "owner")).toBe(1);
    expect(countOutsideIssues("", "owner")).toBe(0);
  });

  it("pools precision over our ids and ignores the other tool", () => {
    const output = [
      "ours",
      "  technical-noindex   tp 3  fp 1  fn 0  precision 0.75  recall 1.00",
      "  technical-dom-wide  tp 4  fp 0  fn 2  precision 1.00  recall 0.67",
      "claude_seo",
      "  technical-noindex   tp 0  fp 9  fn 3  precision 0.00  recall 0.00",
    ].join("\n");

    expect(parsePrecision(output)).toBe("0.875");
    expect(() => parsePrecision("")).toThrow("no scored findings");
  });
});
