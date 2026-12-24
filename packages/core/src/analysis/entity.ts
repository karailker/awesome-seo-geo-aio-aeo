// Entity grounding: do the Organization and WebSite blocks of a site's pages say the same thing? A missing property
// is not a conflict, and blocks with different @id values are treated as different entities.
type Node = { type: string | null; item: Record<string, unknown> };
export type EntityPage = { url: string; nodes: Node[] };
export type Conflict = { entity: "Organization" | "WebSite"; field: string; values: { value: string; urls: string[] }[] };

export const ORGANIZATION_TYPES = ["Organization", "Corporation", "LocalBusiness", "Store", "Restaurant", "OnlineStore", "OnlineBusiness", "NGO"];

const text = (v: unknown): string => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");
const prop = (v: unknown, key: string): unknown => (v !== null && typeof v === "object" ? (v as Record<string, unknown>)[key] : undefined);
const list = (v: unknown): unknown[] => (v === undefined || v === null ? [] : [v].flat());
const joined = (values: string[]): string => [...new Set(values.filter(Boolean))].sort().join(" | ");

const ADDRESS_PARTS = ["streetAddress", "addressLocality", "addressRegion", "postalCode", "addressCountry"];

// One comparable string per property; empty when the block does not give it.
const FIELDS: Record<string, (v: unknown) => string> = {
  name: (v) => text(v).toLowerCase(),
  logo: (v) => joined(list(v).map((x) => text(x) || text(prop(x, "url")) || text(prop(x, "contentUrl")))),
  telephone: (v) => joined(list(v).map((x) => text(x).replace(/\D/g, ""))),
  address: (v) => joined(list(v).map((x) => (text(x) || ADDRESS_PARTS.map((k) => text(prop(x, k)) || text(prop(prop(x, k), "name"))).filter(Boolean).join(", ")).toLowerCase())),
  sameAs: (v) => joined(list(v).map(text)),
};
const COMPARED: Record<Conflict["entity"], string[]> = { Organization: Object.keys(FIELDS), WebSite: ["name"] };

export function entityConflicts(pages: EntityPage[]): Conflict[] {
  const seen = new Map<string, { entity: Conflict["entity"]; field: string; values: Map<string, Set<string>> }>();
  for (const { url, nodes } of pages) {
    for (const node of nodes) {
      const types = node.type?.split(",") ?? [];
      const entity = types.some((t) => ORGANIZATION_TYPES.includes(t)) ? "Organization" : types.includes("WebSite") ? "WebSite" : null;
      if (!entity) continue;
      for (const field of COMPARED[entity]) {
        const value = (FIELDS[field] as (v: unknown) => string)(node.item[field]);
        if (!value) continue;
        const key = `${entity}|${text(node.item["@id"])}|${field}`;
        const slot = seen.get(key) ?? { entity, field, values: new Map<string, Set<string>>() };
        slot.values.set(value, (slot.values.get(value) ?? new Set()).add(url));
        seen.set(key, slot);
      }
    }
  }
  return [...seen.values()]
    .filter((s) => s.values.size > 1)
    .map((s) => ({ entity: s.entity, field: s.field, values: [...s.values].map(([value, urls]) => ({ value, urls: [...urls] })) }));
}
