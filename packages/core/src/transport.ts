// Stores the crawl_check_transport result as one observation and reads the latest one back as report lines.
import { createHash } from "node:crypto";
import { z } from "zod";
import { observations } from "./db/schema.js";
import { assertNotAnotherSite, type Store } from "./db/store.js";

const EXPIRY_WARNING_DAYS = 14; // project-defined

const DataSchema = z.object({
  origin: z.string().url(),
  tls: z.object({ valid: z.boolean().nullable(), expires: z.string().nullable(), error: z.string().nullable() }),
  headers: z.record(z.string().nullable()).nullable(),
  httpToHttps: z.object({ status: z.number(), location: z.string().nullable(), redirectsToHttps: z.boolean() }).nullable(),
  alternateHost: z.object({ url: z.string(), status: z.number(), location: z.string().nullable() }).nullable(),
});
const ReportSchema = z.object({ collectedAt: z.string(), data: DataSchema });

export function ingestTransportReport(store: Store, siteId: string, json: string): { observationId: string } {
  const { collectedAt, data } = ReportSchema.parse(JSON.parse(json));
  assertNotAnotherSite(store, siteId, [data.origin]);
  const observationId = createHash("sha256").update(`${siteId}\n${json}`).digest("hex");
  store.db
    .insert(observations)
    .values({
      id: observationId, siteId, source: "crawl", entityType: "site", entityId: data.origin, metric: "transport_check", value: 1,
      unit: null, periodStart: null, periodEnd: null, collectedAt, freshness: "snapshot",
      dimensionsJson: JSON.stringify(data), provenanceJson: JSON.stringify({ tool: "crawl_check_transport" }),
    })
    .onConflictDoNothing({ target: observations.id })
    .run();
  return { observationId };
}

export type TransportSummary = {
  observationId: string;
  lines: string[];
  unknown: string[];
  counts: { httpNotRedirected: number; twoHosts: number; tlsProblem: number; headersMissing: number };
};

export function transportSummary(store: Store, siteId: string): TransportSummary | null {
  const row = store.sqlite
    .prepare("SELECT id, dimensions_json AS data, collected_at AS at FROM observations WHERE site_id = ? AND metric = 'transport_check' ORDER BY collected_at DESC LIMIT 1")
    .get(siteId) as { id: string; data: string; at: string } | undefined;
  if (!row) return null;
  const d = DataSchema.parse(JSON.parse(row.data));
  const unknown: string[] = [];
  const counts = { httpNotRedirected: 0, twoHosts: 0, tlsProblem: 0, headersMissing: 0 };
  const lines = [`- Checked ${row.at} for ${d.origin} [observation ${row.id}].`];

  if (d.tls.valid === null) unknown.push("certificate");
  else {
    const days = d.tls.expires ? Math.floor((Date.parse(d.tls.expires) - Date.parse(row.at)) / 86_400_000) : null;
    if (!d.tls.valid || (days !== null && days < EXPIRY_WARNING_DAYS)) counts.tlsProblem = 1;
    lines.push(d.tls.valid ? `- Certificate: valid, expires ${d.tls.expires?.slice(0, 10)} (${days} day(s) after the check).` : `- Certificate: NOT VALID (${d.tls.error}).`);
  }

  if (d.headers === null) unknown.push("security headers");
  else {
    const framed = /frame-ancestors/i.test(d.headers["content-security-policy"] ?? "");
    const missing = Object.entries(d.headers)
      .filter(([name, value]) => value === null && !(name === "x-frame-options" && framed))
      .map(([name]) => name);
    counts.headersMissing = missing.length;
    lines.push(`- Missing security headers (trust matter, not a documented ranking factor): ${missing.join(", ") || "none"}.`);
  }

  if (d.httpToHttps === null) unknown.push("HTTP redirect");
  else {
    counts.httpNotRedirected = d.httpToHttps.redirectsToHttps ? 0 : 1;
    lines.push(`- HTTP to HTTPS: ${d.httpToHttps.redirectsToHttps ? "redirects" : "does NOT redirect"} (status ${d.httpToHttps.status}).`);
  }

  if (d.alternateHost === null) unknown.push("alternate host");
  else {
    counts.twoHosts = d.alternateHost.status === 200 ? 1 : 0;
    lines.push(`- Alternate host ${d.alternateHost.url}: status ${d.alternateHost.status}${d.alternateHost.location ? ` to ${d.alternateHost.location}` : ""}${counts.twoHosts ? " (both hosts serve pages)" : ""}.`);
  }
  return { observationId: row.id, lines, unknown, counts };
}
