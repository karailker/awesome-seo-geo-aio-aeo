import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { classifyQuery, INTENT_TERMS, intentMismatch, isBranded, pageClass, readability } from "./content.js";

describe("readability", () => {
  const counts = { words: 200, sentences: 20, syllables: 300 };

  it("uses Flesch Reading Ease for English and Ateşman for Turkish", () => {
    expect(readability({ language: "en", ...counts })).toEqual({ formula: "flesch", score: 70 }); // 206.835 - 10.15 - 126.9
    expect(readability({ language: "tr", ...counts, syllables: 520 })).toEqual({ formula: "atesman", score: 68 }); // 198.825 - 104.455 - 26.1
  });

  it("is not judged under 100 words or without counts", () => {
    expect(readability({ language: "en", words: 99, sentences: 9, syllables: 130 })).toBeNull();
    expect(readability(null)).toBeNull();
  });
});

describe("classifyQuery", () => {
  const classes = (queries: string[]) => queries.map((q) => classifyQuery(q, "acme"));

  it("classifies English queries", () => {
    expect(classes(["buy running shoes", "how to lace a shoe", "shoe shop near me", "acme shoes", "running shoes"])).toEqual(
      ["transactional", "informational", "local", "navigational", null],
    );
  });

  it("classifies Turkish queries, with suffixes", () => {
    expect(classes(["koşu ayakkabısı fiyatları", "ayakkabı nasıl bağlanır", "yakınımdaki ayakkabıcı", "acme giriş", "kırmızı ayakkabı"])).toEqual(
      ["transactional", "informational", "local", "navigational", null],
    );
  });

  it("matches whole words, not parts of them", () => {
    expect(classifyQuery("nedirlik showcase", "acme")).toBeNull();
  });
});

describe("brand terms", () => {
  it("match as whole words, also when they are several words", () => {
    expect(classifyQuery("acme tools review", ["acme tools"])).toBe("navigational");
    expect(classifyQuery("acmeish review", ["acme"])).toBeNull();
    expect(isBranded("new acme tools catalogue", ["acme tools"])).toBe(true);
  });
});

describe("pageClass", () => {
  it("reads the schema type first, then the first path segment", () => {
    expect(pageClass("https://a.example/x/y", ["Product"])).toBe("transactional");
    expect(pageClass("https://a.example/urun/x", ["BlogPosting"])).toBe("informational");
    expect(pageClass("https://a.example/blog/x", [])).toBe("informational");
    expect(pageClass("https://a.example/en/products/x", [])).toBe("transactional");
    expect(pageClass("https://a.example/sube", ["Restaurant"])).toBe("local");
    expect(pageClass("https://a.example/", [])).toBe("navigational");
    expect(pageClass("https://a.example/sayfa", ["WebPage"])).toBeNull();
  });
});

describe("intentMismatch", () => {
  const q = (query: string, impressions: number) => ({ query, impressions });

  it("flags a page whose queries are mostly one class and whose type serves another", () => {
    expect(intentMismatch([q("buy shoes", 80), q("how to clean shoes", 20)], "informational", "acme")).toEqual({ queryClass: "transactional", share: 0.8 });
  });

  it("stays quiet with few impressions, a mixed set, an unknown page type, brand queries or a match", () => {
    expect(intentMismatch([q("buy shoes", 40)], "informational", "acme")).toBeNull();
    expect(intentMismatch([q("buy shoes", 50), q("how to clean shoes", 50)], "informational", "acme")).toBeNull();
    expect(intentMismatch([q("buy shoes", 80)], null, "acme")).toBeNull();
    expect(intentMismatch([q("acme login", 80)], "informational", "acme")).toBeNull();
    expect(intentMismatch([q("buy shoes", 80)], "transactional", "acme")).toBeNull();
    expect(intentMismatch([q("shoes", 80), q("buy shoes", 20)], "informational", "acme")).toBeNull();
  });
});

describe("knowledge/intent-*.txt", () => {
  it("lists the same terms as the code", () => {
    for (const [name, terms] of Object.entries(INTENT_TERMS)) {
      const file = readFileSync(new URL(`../../../../knowledge/intent-${name}.txt`, import.meta.url), "utf8");
      expect(file.split("\n").filter((l) => l && !l.startsWith("#")), name).toEqual(terms);
    }
  });
});
