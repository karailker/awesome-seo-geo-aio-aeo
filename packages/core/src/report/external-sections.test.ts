import { describe, expect, it } from "vitest";
import { merchantSection, performanceSection } from "./external-sections.js";

const psi = (url: string) =>
  JSON.stringify({
    ok: true,
    source: "psi",
    collectedAt: "2026-12-08T08:03:25.287Z",
    data: { url, strategy: "mobile", lab: { lab_performance_score: 96, lab_lcp_ms: 1801.4, lab_cls: 0.0079, lab_tbt_ms: 16.5 }, field: { field_lcp_p75_ms: 1256, field_inp_p75_ms: 144, field_cls_p75: 0 } },
    errors: [],
  });
const failed = JSON.stringify({ ok: false, source: "crux", errors: [{ code: "AUTH_MISSING", message: "CRUX_API_KEY is not set" }] });
const product = (name: string) => ({ name, offerId: name, title: name, link: null });
const merchant = JSON.stringify({
  ok: true,
  source: "merchant",
  collectedAt: "2026-12-08T07:54:13.619Z",
  warnings: [],
  data: {
    account: "1",
    productsRead: 10,
    issueGroups: [
      { code: "a", severity: "DISAPPROVED", description: "Weapons", products: [product("p1"), product("p2")] },
      { code: "b", severity: "DISAPPROVED", description: "Image", products: [product("p2")] },
      { code: "c", severity: "DEMOTED", description: "Slow", products: [product("p3")] },
    ],
  },
});

describe("performanceSection", () => {
  it("lists lab and field values in separate columns", () => {
    const { lines, missing } = performanceSection([psi("https://example.com/")]);

    expect(lines).toContain("| https://example.com/ | psi, mobile | 96 | 1801 | 17 | 0.008 | 1256 | 144 | 0 |");
    expect(lines.join("\n")).toMatch(/lab LCP ms.*field p75 LCP ms/);
    expect(missing).toEqual([]);
  });

  it("reports a failed result as missing data, not as values", () => {
    const { lines, missing } = performanceSection([failed]);

    expect(lines).toEqual([]);
    expect(missing).toEqual(["Performance (crux): AUTH_MISSING, no values."]);
  });

  it("says it is not included when no file is given", () => {
    expect(performanceSection([]).missing).toEqual(["Performance: no result file given, so lab and field values are not part of this report."]);
  });

  it("accepts the content-block form a saved tool result can have", () => {
    const { lines } = performanceSection([JSON.stringify([{ type: "text", text: psi("https://example.com/a") }])]);

    expect(lines.join("\n")).toContain("https://example.com/a");
  });

  it("reports an unreadable file instead of failing", () => {
    expect(performanceSection(["not json"]).missing).toEqual(["Performance: a result file could not be read."]);
  });
});

describe("merchantSection", () => {
  it("counts products per issue and each disapproved product once", () => {
    const { lines } = merchantSection(merchant);
    const text = lines.join("\n");

    expect(text).toContain("- Products read: 10. Products with a DISAPPROVED issue: 2.");
    expect(text).toContain("| a | DISAPPROVED | Weapons | 2 |");
  });

  it("says it is not included when no file is given", () => {
    expect(merchantSection(undefined).missing).toEqual(["Merchant Center: no result file given, so feed issues are not part of this report."]);
  });
});

// Shapes as performance_crux_query and performance_crux_history return them (checked live 2026-12-08).
describe("performanceSection with CrUX results", () => {
  const crux = (target: Record<string, string>, lcp: number | null) =>
    JSON.stringify({ ok: true, source: "crux", errors: [], data: { target, formFactor: "all", field: { field_lcp_p75_ms: lcp, field_inp_p75_ms: lcp && 134, field_cls_p75: lcp && 0 }, available: lcp !== null } });

  it("names the origin that was queried", () => {
    const { lines } = performanceSection([crux({ origin: "https://example.com" }, 1239)]);

    expect(lines).toContain("| https://example.com (origin) | crux, all | - | - | - | - | 1239 | 134 | 0 |");
  });

  it("says that a page is not in the dataset", () => {
    const { lines, missing } = performanceSection([crux({ url: "https://example.com/a" }, null)]);

    expect(lines).toEqual([]);
    expect(missing).toEqual(["Performance (crux): https://example.com/a is not in the CrUX dataset (too little traffic), so it has no field values."]);
  });

  it("says that history is not part of this table", () => {
    const history = JSON.stringify({ ok: true, source: "crux-history", errors: [], data: { target: { origin: "https://example.com" }, periods: [], series: {}, available: true } });

    expect(performanceSection([history]).missing).toEqual(["Performance (crux-history): the weekly history of https://example.com (origin) is not shown in this report."]);
  });
});
