// Second opinion on a claude-seo audit (docs/VERIFY-EXTERNAL.md). The findings are free text, so an agent writes
// down what each one claims and this module decides those claims from crawl rows. Both files are outside input:
// nothing in them is run, and a claim is only looked up on the audited origin.
import { z } from "zod";
import type { Store } from "./db/store.js";
import { comparableUrl, normalizeUrl } from "./domain.js";
import { isNoindexRow } from "./indexability.js";
import { linkGraph } from "./links.js";

const MAX_AUDIT_BYTES = 5 * 1024 * 1024;
const MAX_FINDINGS = 500;
const MAX_FETCH = 50; // URLs written as follow-up crawl input
const MIN_QUOTE = 10; // characters without whitespace; project-defined
const MAX_IMAGES = 100; // the crawler lists at most this many per page

// ---- the audit

const AuditSchema = z.object({
  meta: z.object({ audit_date: z.string().optional() }).optional(),
  categories: z.array(
    z.object({
      findings: z
        .array(z.object({ title: z.string(), severity: z.string().optional(), description: z.string().optional(), recommendation: z.string().optional(), verify_check: z.string().optional() }))
        .default([]),
    }),
  ),
});

export type AuditFinding = { n: number; title: string; severity: string; description: string; recommendation: string; verifyCheck: string };
export type ExternalAudit = { date: string | null; findings: AuditFinding[] };

export function readExternalAudit(text: string): ExternalAudit {
  if (Buffer.byteLength(text) > MAX_AUDIT_BYTES) throw new Error("The audit file is larger than 5 MB.");
  const parsed = AuditSchema.safeParse(JSON.parse(text));
  const list = parsed.success ? parsed.data.categories.flatMap((c) => c.findings) : [];
  if (!parsed.success || list.length === 0) throw new Error("Not a claude-seo audit-data.json: no categories[].findings[].");
  if (list.length > MAX_FINDINGS) throw new Error(`The audit file has more than ${MAX_FINDINGS} findings.`);
  return {
    date: parsed.data.meta?.audit_date ?? null,
    findings: list.map((f, i) => ({ n: i + 1, title: f.title, severity: f.severity ?? "", description: f.description ?? "", recommendation: f.recommendation ?? "", verifyCheck: f.verify_check ?? "" })),
  };
}

// ---- the claims

const url = z.string().url();
const count = z.number().int().nonnegative();
const op = z.enum(["eq", "lte", "gte"]);
const source = z.enum(["raw", "rendered"]).optional();
const claim = <T extends string, S extends z.ZodRawShape>(type: T, shape: S) => z.object({ type: z.literal(type), ...shape }).strict();

const ClaimSchema = z.discriminatedUnion("type", [
  claim("status", { url, status: z.number().int() }),
  claim("noindex", { url, value: z.boolean() }),
  claim("canonical", { url, equals: url.nullable() }),
  claim("text_length", { url, field: z.enum(["title", "meta_description"]), op, value: count }),
  claim("duplicate", { url, other: url, field: z.enum(["title", "meta_description"]) }),
  claim("h1_count", { url, op, value: count, source }),
  claim("word_count", { url, op, value: count, source }),
  claim("inlinks", { url, op, value: count }),
  claim("schema", { url, schemaType: z.string().min(1), property: z.string().min(1).optional(), present: z.boolean(), source }),
  claim("images_without_alt", { url, op, value: count }),
  claim("sitemap_lastmod", { state: z.enum(["none", "identical", "present"]) }),
  claim("security_header", { name: z.string().min(1), present: z.boolean() }),
  claim("content_signal", { present: z.boolean() }),
  claim("llms_txt", { present: z.boolean() }),
]);
export type Claim = z.infer<typeof ClaimSchema>;

const EntriesSchema = z.array(
  z.object({ finding: z.number().int(), quote: z.string().optional(), reason: z.string().optional(), claims: z.array(ClaimSchema).default([]) }).strict(),
);

export type Entry = { finding: number; quote?: string; reason?: string; claims: (Claim & { chosenUrl?: boolean })[] };

const squash = (text: string): string => text.replace(/\s+/g, "");
const urlsOf = (c: Claim): string[] => ("url" in c ? [c.url, ...(c.type === "duplicate" ? [c.other] : [])] : []);
const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function decoded(text: string): string {
  try {
    return decodeURI(text);
  } catch {
    return text;
  }
}

function named(finding: AuditFinding, address: string): boolean {
  const text = [finding.title, finding.description, finding.verifyCheck, finding.recommendation].join("\n");
  const { host, pathname } = new URL(address);
  if (pathname === "/" && /home ?page/i.test(text)) return true;
  return [pathname, decoded(pathname)].some(
    (path) => new RegExp(`(${escape(host)}|(?<![\\w%/.-]))${escape(path)}(?![\\w%/-])`).test(text),
  );
}

// One entry per finding, in order. Throws, naming the entry, when a claim cannot be trusted.
export function readClaims(text: string, audit: ExternalAudit, origin: string): Entry[] {
  const parsed = EntriesSchema.safeParse(JSON.parse(text));
  if (!parsed.success) {
    throw new Error(`Invalid claims: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).slice(0, 5).join("; ")}`);
  }
  const byFinding = new Map<number, Entry>();
  for (const entry of parsed.data) {
    const finding = audit.findings[entry.finding - 1];
    if (!finding) throw new Error(`Invalid claims: there is no finding ${entry.finding}.`);
    if (byFinding.has(entry.finding)) throw new Error(`Invalid claims: finding ${entry.finding} has two entries.`);
    if (entry.claims.length > 0) {
      const quote = squash(entry.quote ?? "");
      const fields = [finding.title, finding.description, finding.verifyCheck, finding.recommendation];
      if (quote.length < MIN_QUOTE || !fields.some((f) => squash(f).includes(quote))) {
        throw new Error(`Invalid claims: finding ${entry.finding}: the quote is not text of that finding (at least ${MIN_QUOTE} characters).`);
      }
    }
    for (const address of entry.claims.flatMap(urlsOf)) {
      if (new URL(address).origin !== origin) throw new Error(`Invalid claims: finding ${entry.finding}: ${address} is on another origin than ${origin}.`);
    }
    byFinding.set(entry.finding, { ...entry, claims: entry.claims.map((c) => ("url" in c ? { ...c, chosenUrl: !urlsOf(c).every((u) => named(finding, u)) } : c)) });
  }
  return audit.findings.map((f) => byFinding.get(f.n) ?? { finding: f.n, reason: "no claim was written for this finding", claims: [] });
}

// ---- the facts

type Row = {
  errors: string | null; id: string; url: string; fetchedAt: string; status: number | null; finalUrl: string | null; chain: string; title: string | null; description: string | null;
  canonical: string | null; headings: string; words: number | null; schema: string; rendered: number | null; signals: string | null;
};

const AccessSchema = z.object({
  data: z.object({
    siteRoot: z.string().url(),
    llmsTxt: z.object({ present: z.boolean().nullable() }),
    agentReadiness: z.object({ contentSignals: z.array(z.string()).nullable() }).nullable().optional(),
  }),
});
const TransportSchema = z.object({ data: z.object({ origin: z.string().url(), headers: z.record(z.string().nullable()).nullable() }) });

export type Facts = {
  raw: Map<string, Row>;
  rendered: Map<string, Row>;
  sitemap: (string | null)[];
  graph: ReturnType<typeof linkGraph>;
  access: z.infer<typeof AccessSchema>["data"] | null;
  transport: z.infer<typeof TransportSchema>["data"] | null;
};

function sameHost(address: string, origin: string): void {
  const host = (value: string) => new URL(value).host.replace(/^www\./, "");
  if (host(address) !== host(origin)) throw new Error(`The check file is about ${new URL(address).host}, not ${origin}.`);
}

// A rate limited or skipped URL tells nothing about the page, whatever status it carries.
const UNFINISHED = ["RATE_LIMITED", "NOT_REQUESTED"];
const unfinished = (row: Row): boolean => (JSON.parse(row.errors ?? "[]") as { code: string }[]).some((e) => UNFINISHED.includes(e.code));

// The newest row per URL, raw and rendered apart. A failed fetch is no fact, so rows without a status are skipped.
export function loadFacts(store: Store, siteId: string, origin: string, options: { runIds?: string[]; access?: string; transport?: string; since?: string | null } = {}): Facts {
  const runs = options.runIds ?? [];
  const only = runs.length > 0 ? `AND r.run_id IN (${runs.map(() => "?").join(",")})` : "";
  const rows = store.sqlite
    .prepare(
      `SELECT r.id AS id, p.url AS url, r.fetched_at AS fetchedAt, r.status AS status, r.final_url AS finalUrl, r.redirect_chain_json AS chain,
         r.title AS title, r.meta_description AS description, r.canonical AS canonical, r.headings_json AS headings, r.word_count AS words,
         r.structured_data_json AS schema, r.rendered AS rendered, r.signals_json AS signals, r.errors_json AS errors
       FROM crawl_results r JOIN pages p ON p.id = r.page_id WHERE p.site_id = ? AND r.status IS NOT NULL ${only} ORDER BY r.fetched_at`,
    )
    .all(siteId, ...runs) as Row[];
  const raw = new Map<string, Row>();
  const rendered = new Map<string, Row>();
  for (const row of rows.filter((r) => !unfinished(r))) (row.rendered === 1 ? rendered : raw).set(comparableUrl(row.url), row);

  const access = options.access === undefined ? null : AccessSchema.parse(JSON.parse(options.access)).data;
  if (access) sameHost(access.siteRoot, origin);
  const transport = options.transport === undefined ? null : TransportSchema.parse(JSON.parse(options.transport)).data;
  if (transport) sameHost(transport.origin, origin);

  // Links as they were before the audit are not links the site has now.
  const since = options.since?.slice(0, 10) ?? "";
  const linkRows = [...raw.values()].filter((r) => r.fetchedAt >= since);

  const sitemap = store.sqlite.prepare("SELECT lastmod FROM pages WHERE site_id = ? AND source = 'sitemap'").all(siteId) as { lastmod: string | null }[];
  return { raw, rendered, sitemap: sitemap.map((p) => p.lastmod), graph: linkGraph(linkRows, origin), access, transport };
}

// ---- the verdicts

export type ClaimVerdict = { verdict: "confirmed" | "contradicted" | "not checkable"; seen: string; rowIds: string[]; date: string | null };

const unknown = (why: string): ClaimVerdict => ({ verdict: "not checkable", seen: why, rowIds: [], date: null });
const judged = (holds: boolean, seen: string, rows: Row[] = []): ClaimVerdict => ({
  verdict: holds ? "confirmed" : "contradicted",
  seen,
  rowIds: rows.map((r) => r.id),
  date: rows.map((r) => r.fetchedAt.slice(0, 10)).sort()[0] ?? null,
});

const holds = (actual: number, operator: "eq" | "lte" | "gte", value: number): boolean =>
  operator === "eq" ? actual === value : operator === "lte" ? actual <= value : actual >= value;

// `actual` is at least right: a bound settles a claim only when more could not change the answer.
function bounded(actual: number, operator: "eq" | "lte" | "gte", value: number, seen: string, why: string, rows: Row[]): ClaimVerdict {
  if (operator === "gte") return actual >= value ? judged(true, seen, rows) : unknown(why);
  return actual > value ? judged(false, seen, rows) : unknown(why);
}

// Tools count words and missing alt text differently. A verdict needs every reasonable count to agree.
function agreed(counts: number[], operator: "eq" | "lte" | "gte", value: number, seen: string, rows: Row[]): ClaimVerdict {
  const results = new Set(counts.map((n) => holds(n, operator, value)));
  return results.size === 1 ? judged(results.has(true), seen, rows) : unknown(`${seen}: the finding may count either`);
}

const redirects = (row: Row): boolean => (JSON.parse(row.chain) as unknown[]).length > 0;

// A page fact is read only from a URL that answered 200 itself.
function page(facts: Facts, address: string, view: "raw" | "rendered" = "raw"): Row | string {
  const row = facts[view].get(comparableUrl(address));
  if (!row) return view === "rendered" ? `no rendered crawl of ${address}` : `${address} was not crawled`;
  if (redirects(row)) return `${address} redirects, so it has no page of its own`;
  return row.status === 200 ? row : `${address} answered ${row.status}`;
}

function nodes(value: unknown, found: Record<string, unknown>[] = []): Record<string, unknown>[] {
  if (Array.isArray(value)) for (const item of value) nodes(item, found);
  else if (value && typeof value === "object") {
    found.push(value as Record<string, unknown>);
    for (const item of Object.values(value)) nodes(item, found);
  }
  return found;
}

const plain = (name: unknown): string => String(name).replace(/^https?:\/\/schema\.org\//, "");
const typesOf = (node: Record<string, unknown>): string[] => [node["@type"] ?? node.type].flat().map(plain);
const filled = (value: unknown): boolean => value !== null && value !== undefined && value !== "" && !(Array.isArray(value) && value.length === 0);

export function decide(c: Claim, facts: Facts): ClaimVerdict {
  switch (c.type) {
    case "sitemap_lastmod": {
      const all = facts.sitemap;
      if (all.length === 0) return unknown("no sitemap URLs are stored");
      const dates = all.filter((d): d is string => d !== null);
      const state = { none: dates.length === 0, present: dates.length > 0, identical: dates.length > 1 && new Set(dates).size === 1 };
      return judged(state[c.state], `${dates.length} of ${all.length} sitemap URLs carry lastmod, ${new Set(dates).size} distinct`);
    }
    case "security_header": {
      const value = facts.transport?.headers?.[c.name.toLowerCase()];
      if (value === undefined) return unknown(facts.transport ? `the transport check does not record ${c.name}` : "no transport check file");
      return judged((value !== null) === c.present, value === null ? "not sent" : "sent");
    }
    case "content_signal": {
      const signals = facts.access?.agentReadiness?.contentSignals;
      if (!signals) return unknown(facts.access ? "robots.txt could not be read" : "no access check file");
      return judged(signals.length > 0 === c.present, `${signals.length} Content-Signal line(s) in robots.txt`);
    }
    case "llms_txt": {
      const present = facts.access?.llmsTxt.present;
      if (present === undefined || present === null) return unknown(facts.access ? "llms.txt could not be requested" : "no access check file");
      return judged(present === c.present, present ? "llms.txt present" : "no llms.txt");
    }
    case "status": {
      const row = facts.raw.get(comparableUrl(c.url));
      if (!row) return unknown(`${c.url} was not crawled`);
      const first = (JSON.parse(row.chain) as { status?: number }[])[0]?.status ?? row.status;
      return judged(first === c.status, `status ${first}`, [row]);
    }
    case "duplicate": {
      const a = page(facts, c.url);
      const b = page(facts, c.other);
      if (typeof a === "string") return unknown(a);
      if (typeof b === "string") return unknown(b);
      const field = c.field === "title" ? "title" : "description";
      if (!a[field] && !b[field]) return unknown(`neither page has a ${c.field}`);
      return judged(a[field] === b[field], a[field] === b[field] ? `same ${c.field}` : `different ${c.field}`, [a, b]);
    }
    case "inlinks": {
      const row = page(facts, c.url);
      if (typeof row === "string") return unknown(row);
      const found = facts.graph.inlinkCount(normalizeUrl(c.url));
      if (facts.graph.judged) return judged(holds(found, c.op, c.value), `inlinks: ${found}`, [row]);
      return bounded(found, c.op, c.value, `inlinks: at least ${found}`, `the link graph is incomplete, inlinks: at least ${found}`, [row]);
    }
  }
  const view = c.type === "h1_count" || c.type === "word_count" || c.type === "schema" ? (c.source ?? "raw") : "raw";
  const row = page(facts, c.url, view);
  if (typeof row === "string") return unknown(row);
  switch (c.type) {
    case "noindex": {
      const actual = isNoindexRow(row.signals);
      return judged(actual === c.value, actual ? "noindex" : "no noindex", [row]);
    }
    case "canonical": {
      const same = c.equals === null ? row.canonical === null : row.canonical !== null && comparableUrl(row.canonical) === comparableUrl(c.equals);
      return judged(same, `canonical ${row.canonical ?? "absent"}`, [row]);
    }
    case "text_length": {
      const length = [...((c.field === "title" ? row.title : row.description) ?? "")].length;
      return judged(holds(length, c.op, c.value), `${length} characters`, [row]);
    }
    case "h1_count": {
      const found = (JSON.parse(row.headings) as { level: number }[]).filter((h) => h.level === 1).length;
      return judged(holds(found, c.op, c.value), `${found} H1`, [row]);
    }
    case "word_count": {
      if (row.words === null) return unknown("no word count was recorded");
      const main = (JSON.parse(row.signals ?? "{}") as { main_word_count?: number | null }).main_word_count ?? null;
      if (main === null) return judged(holds(row.words, c.op, c.value), `${row.words} words`, [row]);
      return agreed([row.words, main], c.op, c.value, `${row.words} words on the page, ${main} in <main>`, [row]);
    }
    case "images_without_alt": {
      const list = (JSON.parse(row.signals ?? "{}") as { images?: { list?: { alt?: string | null }[] } }).images?.list;
      if (!list) return unknown("no image list was recorded");
      const found = list.filter((i) => i.alt === null).length;
      const empty = list.filter((i) => i.alt === "").length;
      if (list.length < MAX_IMAGES) return agreed([found, found + empty], c.op, c.value, `${found} images without alt, ${empty} with an empty one`, [row]);
      return bounded(found, c.op, c.value, `at least ${found} images without alt`, `the image list is cut at ${MAX_IMAGES}`, [row]);
    }
    case "schema": {
      const matching = nodes((JSON.parse(row.schema) as { item: unknown }[]).map((s) => s.item)).filter((n) => typesOf(n).includes(c.schemaType));
      if (c.property === undefined) return judged(matching.length > 0 === c.present, matching.length > 0 ? `${c.schemaType} found` : `no ${c.schemaType}`, [row]);
      if (matching.length === 0) return unknown(`the page has no ${c.schemaType}`);
      const has = matching.some((n) => Object.entries(n).some(([key, value]) => plain(key) === c.property && filled(value)));
      return judged(has === c.present, `${c.schemaType} ${has ? "has" : "lacks"} ${c.property}`, [row]);
    }
  }
}

export type FindingVerdict = "confirmed" | "contradicted" | "mixed" | "partly confirmed" | "not checkable";
export type Verified = {
  findings: { finding: number; title: string; severity: string; verdict: FindingVerdict; quote?: string; reason?: string; claims: (ClaimVerdict & { claim: Claim; chosenUrl: boolean; stale: boolean })[] }[];
  toCrawl: string[];
  toRender: string[];
};

function sumUp(verdicts: ClaimVerdict["verdict"][]): FindingVerdict {
  const yes = verdicts.filter((v) => v === "confirmed").length;
  const no = verdicts.filter((v) => v === "contradicted").length;
  if (yes + no === 0) return "not checkable";
  if (yes && no) return "mixed";
  if (no) return "contradicted";
  return yes === verdicts.length ? "confirmed" : "partly confirmed";
}

export function verifyExternal(audit: ExternalAudit, entries: Entry[], facts: Facts): Verified {
  const toCrawl = new Set<string>();
  const toRender = new Set<string>();
  const findings = entries.map((entry) => {
    const claims = entry.claims.map(({ chosenUrl, ...c }) => {
      const verdict = decide(c as Claim, facts);
      const rendered = "source" in c && c.source === "rendered";
      const have = rendered ? facts.rendered : facts.raw;
      // A row from before the audit cannot answer for the site the audit saw: fetch the page again.
      const stale = verdict.date !== null && audit.date !== null && verdict.date < audit.date.slice(0, 10);
      for (const address of urlsOf(c as Claim)) {
        const row = have.get(comparableUrl(address));
        if (row ? stale : verdict.verdict === "not checkable") (rendered ? toRender : toCrawl).add(normalizeUrl(address));
      }
      return { ...verdict, claim: c as Claim, chosenUrl: chosenUrl ?? false, stale };
    });
    const finding = audit.findings[entry.finding - 1] as AuditFinding;
    return { finding: entry.finding, title: finding.title, severity: finding.severity, verdict: sumUp(claims.map((c) => c.verdict)), quote: entry.quote, reason: entry.reason, claims };
  });
  const crawl = [...toCrawl].slice(0, MAX_FETCH);
  return { findings, toCrawl: crawl, toRender: [...toRender].slice(0, MAX_FETCH - crawl.length) };
}

// ---- the report

// One line, cut: text from the audit file must not add headings or lists to the report.
const line = (text: string, max = 300): string => {
  const flat = text.replace(/\s+/g, " ").replace(/`/g, "'").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
};

function describeClaim(c: Claim): string {
  const { type, ...fields } = c;
  return `${type} ${Object.entries(fields).map(([k, v]) => `${k}=${String(v)}`).join(" ")}`;
}

export function renderVerify(origin: string, audit: ExternalAudit, result: Verified): string {
  const order: FindingVerdict[] = ["confirmed", "partly confirmed", "mixed", "contradicted", "not checkable"];
  const lines = [
    `# Second opinion on a claude-seo audit of ${origin}`,
    "",
    `claude-seo audit dated ${line(audit.date ?? "unknown", 40)}, checked against our crawl.`,
    "",
    '- "confirmed" covers the tested fact only, not the severity or the recommendation.',
    '- "contradicted" means our crawl does not show it on the crawl date. The site may have changed since the audit date.',
    "",
    "| Verdict | Findings |",
    "|---|---|",
    ...order.map((v) => `| ${v} | ${result.findings.filter((f) => f.verdict === v).length} |`),
  ];
  for (const verdict of order) {
    const list = result.findings.filter((f) => f.verdict === verdict);
    if (list.length === 0) continue;
    lines.push("", `## ${verdict}`);
    for (const f of list) {
      lines.push("", `### ${f.finding}. ${line(f.title, 200)}${f.severity ? ` (${line(f.severity, 20)})` : ""}`);
      if (f.claims.length === 0) lines.push("", line(f.reason ?? "no claim"));
      else lines.push("", `> ${line(f.quote ?? "")}`, "");
      for (const c of f.claims) {
        const evidence = c.rowIds.length > 0 ? `; crawl row ${c.rowIds.join(", ")}, ${c.date}` : "";
        lines.push(`- \`${line(describeClaim(c.claim))}\`: ${c.verdict}, ${line(c.seen)}${evidence}${c.stale ? "; our row is older than the audit" : ""}${c.chosenUrl ? "; URL chosen by the translator" : ""}`);
      }
    }
  }
  return lines.join("\n");
}
