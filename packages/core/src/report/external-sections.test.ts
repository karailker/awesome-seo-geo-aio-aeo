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
  it("lists lab and field values in separate tables", () => {
    const { lines, missing } = performanceSection([psi("https://example.com/")]);
    const text = lines.join("\n");

    expect(lines).toContain("| https://example.com/ | psi, mobile | 96 | 1801 | 17 | 0.008 |");
    expect(lines).toContain("| https://example.com/ | psi, mobile | 1256 | 144 | 0 |");
    expect(text).not.toMatch(/\|.*lab.*field.*\|/);
    expect(text.indexOf("### Lab")).toBeLessThan(text.indexOf("### Field"));
    expect(missing).toEqual([]);
  });

  it("reports a failed result as missing data, not as values", () => {
    const { lines, missing } = performanceSection([failed]);

    expect(lines).toEqual([]);
    expect(missing).toEqual(["Performance (crux): AUTH_MISSING, no values."]);
  });

  it("says it is not included when no file is given", () => {
    expect(performanceSection([]).missing).toEqual(["Performance: no PageSpeed Insights or CrUX result file given, so lab and field values are not part of this report. Set PAGESPEED_API_KEY and CRUX_API_KEY from docs/CREDENTIALS.md. Local Lighthouse runs only when Chrome is installed."]);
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

  it("says destinations are unknown for a result saved without destination data", () => {
    const { missing } = merchantSection(merchant);

    expect(missing).toEqual([expect.stringContaining("destinations are unknown")]);
  });

  describe("with destination data", () => {
    const withDestinations = JSON.stringify({
      ok: true, source: "merchant", collectedAt: "2026-12-10T07:00:00.000Z", warnings: [],
      data: {
        account: "1234567890", productsRead: 4,
        disapprovedProductsByContext: { VIDEO_ADS: 1, SHOPPING_ADS: 1, SOME_NEW_SURFACE: 1, FREE_LISTINGS: 1 },
        rejectedOnlyOnAdSurfaces: { count: 2, products: [] },
        issueGroups: [
          { code: "weapons_policy", severity: "DISAPPROVED", description: "Weapons", productCount: 3, contexts: ["SHOPPING_ADS", "FREE_LISTINGS"], products: [product("p1")] },
        ],
      },
    });

    it("leads with free listings and Shopping ads, then other contexts, with the ad-only count", () => {
      const { lines, missing } = merchantSection(withDestinations);
      const text = lines.join("\n");

      expect(text).toContain("| FREE_LISTINGS | 1 |\n| SHOPPING_ADS | 1 |\n| SOME_NEW_SURFACE | 1 |\n| VIDEO_ADS | 1 |");
      expect(text).toContain("Disapproved only on ad surfaces, with free listings not disapproved: 2.");
      expect(missing).toEqual([]);
    });

    it("shows products and contexts per code and says a code count is not a count of products lost on free listings", () => {
      const text = merchantSection(withDestinations).lines.join("\n");

      expect(text).toContain("| weapons_policy | DISAPPROVED | Weapons | 3 | FREE_LISTINGS, SHOPPING_ADS |");
      expect(text).toContain("It is not the number of products lost on free listings");
    });
  });

  it("says it is not included when no file is given", () => {
    expect(merchantSection(undefined).missing).toEqual(["Merchant Center: no result file given, so feed issues are not part of this report. Set GOOGLE_SERVICE_ACCOUNT_KEY_FILE and the Merchant account id from docs/CREDENTIALS.md."]);
  });
});

// Shapes as performance_crux_query and performance_crux_history return them (checked live 2026-12-08).
describe("performanceSection with CrUX results", () => {
  const crux = (target: Record<string, string>, lcp: number | null) =>
    JSON.stringify({ ok: true, source: "crux", errors: [], data: { target, formFactor: "all", field: { field_lcp_p75_ms: lcp, field_inp_p75_ms: lcp && 134, field_cls_p75: lcp && 0 }, available: lcp !== null } });

  it("names the origin that was queried", () => {
    const { lines } = performanceSection([crux({ origin: "https://example.com" }, 1239)]);

    expect(lines).toContain("| https://example.com (origin) | crux, all | 1239 | 134 | 0 |");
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
