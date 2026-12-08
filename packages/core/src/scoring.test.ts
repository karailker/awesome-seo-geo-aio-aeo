import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { actionPlan, ACTIONS, technicalScore } from "./scoring.js";

const fact = (id: string, severity: "high" | "medium" | "low" | "info", count: number) => ({ id, title: id, severity, count });
const basis = { pages: 100, unsignalled: 0, errored: 0, urls: 100 };

describe("technicalScore", () => {
  it("subtracts severity weight times the affected share, and nothing for info", () => {
    const result = technicalScore([fact("technical-noindex", "high", 20), fact("technical-canonical-missing", "low", 100), fact("technical-redirects", "info", 100)], basis);

    // 100 - 25*0.2 - 4*1
    expect(result).toEqual({ score: 91, withheld: null, partialScope: null });
  });

  it("caps the share at one and never goes below zero", () => {
    const many = Array.from({ length: 6 }, (_, i) => fact(`f${i}`, "high", 500));

    expect(technicalScore(many, basis).score).toBe(0);
  });

  it("labels the score as covering the checked pages only when less than half of the sitemap was checked", () => {
    const low = technicalScore([], { ...basis, sitemapChecked: 49, sitemapTotal: 100 });
    const half = technicalScore([], { ...basis, sitemapChecked: 50, sitemapTotal: 100 });
    const none = technicalScore([], basis);

    expect(low.score).toBe(100);
    expect(low.partialScope).toBe("only 49 of 100 sitemap URLs were checked");
    expect(half.partialScope).toBeNull();
    expect(none.partialScope).toBeNull();
  });

  it("is withheld when pages are missing, unsignalled or mostly failed", () => {
    expect(technicalScore([], { ...basis, pages: 0 }).withheld).toContain("no HTML page");
    expect(technicalScore([], { ...basis, unsignalled: 1 }).withheld).toContain("without page signals");
    expect(technicalScore([], { ...basis, errored: 60 }).withheld).toContain("failed");
    expect(technicalScore([], { ...basis, unsignalled: 1 }).score).toBeNull();
  });
});

describe("actionPlan", () => {
  it("orders by points lost then count, with a fix and a verification for each", () => {
    const lines = actionPlan([fact("technical-canonical-missing", "low", 100), fact("technical-noindex", "high", 50), fact("technical-redirects", "info", 5)], 100);

    expect(lines[0]).toContain("technical-noindex");
    expect(lines.join("\n")).toContain(`Fix: ${ACTIONS["technical-noindex"]?.fix}`);
    expect(lines.join("\n")).toContain("Verify:");
    expect(lines.join("\n")).not.toContain("technical-redirects");
  });

  it("has an action for every fact the technical audit can emit with a severity above info", () => {
    const source = readFileSync(new URL("./report/technical-audit.ts", import.meta.url), "utf8");
    const ids = [...source.matchAll(/id: "(technical-[a-z0-9-]+)".*severity: "(low|medium|high)"/g)].map((m) => m[1] as string);

    expect(ids.length).toBeGreaterThan(15);
    expect(ids.filter((id) => !ACTIONS[id])).toEqual([]);
  });
});

describe("a score with something to fix", () => {
  const basis = { pages: 10000, unsignalled: 0, errored: 0, urls: 10000 };

  it("never rounds up to 100", () => {
    expect(technicalScore([{ id: "technical-noindex", title: "t", count: 1, severity: "high" }], basis).score).toBe(99);
  });

  it("is 100 when only information items exist", () => {
    expect(technicalScore([{ id: "technical-redirects", title: "t", count: 50, severity: "info" }], basis).score).toBe(100);
  });
});
