import { describe, expect, it } from "vitest";
import { sampleByTemplate } from "./template-groups.js";

const O = "https://example.com";
const many = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${O}/${prefix}/item-${String(i).padStart(4, "0")}`);
// 5,000 URLs: two large template groups, one small one, and the home page with a few top-level pages.
const SITE = [...many("products", 4000), ...many("blogs", 991), ...many("pages", 5), `${O}/`, `${O}/about`, `${O}/contact`, `${O}/search`];
const groupOf = (url: string) => url.slice(O.length).split("/")[1] ?? "";
const counts = (urls: string[]) => urls.reduce<Record<string, number>>((c, u) => ({ ...c, [groupOf(u)]: (c[groupOf(u)] ?? 0) + 1 }), {});

describe("sampleByTemplate", () => {
  it("takes every group, the small ones in full, and shares the rest", () => {
    const sample = sampleByTemplate(SITE, 500);

    expect(SITE).toHaveLength(5000);
    expect(sample.urls).toHaveLength(500);
    expect(new Set(sample.urls).size).toBe(500);
    expect(counts(sample.urls)).toMatchObject({ pages: 5, "": 1 });
    expect(counts(sample.urls).products).toBeGreaterThanOrEqual(245);
    expect(counts(sample.urls).blogs).toBeGreaterThanOrEqual(245);
    expect(sample.urls).toContain(`${O}/`);
    expect(sample).toMatchObject({ groups: 3, notSampled: [] });
    expect(sampleByTemplate([...SITE].reverse(), 500).urls).toEqual(sample.urls);
  });

  it("spreads a group's sample over the whole group", () => {
    const picked = sampleByTemplate(many("products", 100), 4).urls;

    expect(picked).toEqual([0, 25, 50, 75].map((i) => many("products", 100)[i]));
  });

  it("returns everything when the limit covers it", () => {
    expect(sampleByTemplate(many("products", 3), 500).urls).toHaveLength(3);
  });

  it("names the groups it had no room for", () => {
    const sample = sampleByTemplate([...many("a", 30), ...many("b", 20), ...many("c", 10)], 2);

    expect(sample.urls).toHaveLength(2);
    expect(sample.notSampled).toEqual(["/c/*"]);
  });
});
