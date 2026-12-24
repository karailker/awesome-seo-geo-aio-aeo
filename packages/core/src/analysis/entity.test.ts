import { describe, expect, it } from "vitest";
import { entityConflicts } from "./entity.js";

const page = (url: string, ...nodes: [string, Record<string, unknown>][]) => ({ url, nodes: nodes.map(([type, item]) => ({ type, item })) });
const org = (item: Record<string, unknown>): [string, Record<string, unknown>] => ["Organization", item];

describe("entityConflicts", () => {
  it("reports two Organization blocks that disagree, with the pages of each value", () => {
    const found = entityConflicts([
      page("https://a.example/", org({ name: "Acme", telephone: "+90 (212) 000 00 00" })),
      page("https://a.example/about", org({ name: "Acme Ltd", telephone: "+90 212 000 0000" })),
    ]);

    expect(found).toEqual([
      { entity: "Organization", field: "name", values: [{ value: "acme", urls: ["https://a.example/"] }, { value: "acme ltd", urls: ["https://a.example/about"] }] },
    ]);
  });

  it("compares logo, sameAs as a set, and a structured address", () => {
    const address = { "@type": "PostalAddress", streetAddress: "1 Main St", addressLocality: "Izmir" };
    const found = entityConflicts([
      page("https://a.example/", org({ logo: "https://a.example/l.png", sameAs: ["https://x.example/a", "https://y.example/a"], address })),
      page("https://a.example/b", org({ logo: { "@type": "ImageObject", url: "https://a.example/l.png" }, sameAs: ["https://y.example/a", "https://x.example/a"], address: { ...address, addressLocality: "Ankara" } })),
    ]);

    expect(found.map((c) => c.field)).toEqual(["address"]);
  });

  it("leaves a missing property, different @id entities and other types alone", () => {
    expect(entityConflicts([
      page("https://a.example/", org({ name: "Acme" }), ["WebSite", { name: "Acme Site" }]),
      page("https://a.example/b", org({ telephone: "1" }), ["Person", { name: "Bob" }]),
      page("https://a.example/c", org({ "@id": "#partner", name: "Partner" })),
    ])).toEqual([]);
  });
});
