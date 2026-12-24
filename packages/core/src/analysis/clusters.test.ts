import { describe, expect, it } from "vitest";
import { cannibalisation, clusterQueries, stems } from "./clusters.js";

const row = (query: string, page: string, clicks: number, impressions = clicks * 10) => ({ query, page, clicks, impressions });

describe("stems", () => {
  it("drops question words and cuts endings, in Turkish and English", () => {
    expect([...stems("Yergi ne demek")]).toEqual(["yergi"]);
    expect([...stems("bulmacalarının çözümleri")]).toEqual(["bulma", "çözüm"]);
    expect([...stems("how to fix widgets")]).toEqual(["fix", "widge"]);
  });
});

describe("clusterQueries", () => {
  it("puts wordings of one question together and keeps different topics apart", () => {
    const clusters = clusterQueries([
      { query: "blue widget price", impressions: 100 }, { query: "blue widgets prices", impressions: 40 },
      { query: "red widget price", impressions: 30 }, { query: "yergi nedir", impressions: 20 }, { query: "yergi ne demek", impressions: 10 },
    ]);

    expect(clusters).toEqual([["blue widget price", "blue widgets prices"], ["red widget price"], ["yergi nedir", "yergi ne demek"]]);
  });
});

describe("cannibalisation", () => {
  it("reports a cluster whose clicks two pages share", () => {
    const found = cannibalisation([row("blue widget guide", "/a", 8), row("blue widgets guide", "/b", 6), row("blue widget guide", "/c", 1)], ["acme"]);

    expect(found).toEqual([{ head: "blue widget guide", queries: ["blue widget guide", "blue widgets guide"], clicks: 15, pages: [{ page: "/a", clicks: 8 }, { page: "/b", clicks: 6 }] }]);
  });

  it("leaves alone one dominant page, few clicks, brand queries and two fragments of one page", () => {
    expect(cannibalisation([row("green lamp", "/a", 90), row("green lamp", "/b", 5)], ["acme"])).toEqual([]);
    expect(cannibalisation([row("green lamp", "/a", 4), row("green lamp", "/b", 4)], ["acme"])).toEqual([]);
    expect(cannibalisation([row("acme lamp", "/a", 20), row("acme lamp", "/b", 20)], ["acme"])).toEqual([]);
    expect(cannibalisation([row("green lamp", "https://e.com/a#x", 20), row("green lamp", "https://e.com/a", 20)], ["acme"])).toEqual([]);
  });
});
