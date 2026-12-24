// Machine-readable form of the full audit (`awesome-seo audit --json <file>`): the same facts, findings, ranking,
// action plan and missing-data lines as the Markdown report, plus a validator (`awesome-seo audit-validate`).
// Severities and the score are project-defined (docs/SCORING.md); nothing here is a ranking factor of a search engine.
import { z } from "zod";

export const AUDIT_SCHEMA_VERSION = 1;

const Severity = z.enum(["info", "low", "medium", "high"]);
const Count = z.number().int().nonnegative();
const RANK = { high: 0, medium: 1, low: 2, info: 3 } as const;

export const AuditDataSchema = z.object({
  schemaVersion: z.literal(AUDIT_SCHEMA_VERSION),
  meta: z.object({
    origin: z.string().url(),
    runIds: z.array(z.string().min(1)).min(1),
    period: z.object({ start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).nullable(),
    mode: z.enum(["quick", "deep"]),
    generatedAt: z.string().datetime(), // ISO 8601, UTC
  }),
  technical: z.object({
    score: z.number().int().min(0).max(100).nullable(),
    withheld: z.string().min(1).nullable(),
    partialScope: z.string().min(1).nullable(),
    // evidenceIds is optional so older files still validate.
    facts: z.array(z.object({ id: z.string().min(1), title: z.string().min(1), count: Count, severity: Severity, evidenceIds: z.array(z.string().min(1)).optional() })),
  }),
  findings: z.array(
    z.object({
      source: z.enum(["geo", "seo"]),
      id: z.string().min(1),
      title: z.string().min(1),
      severity: Severity,
      confidence: z.enum(["high", "medium", "low"]),
      basis: z.enum(["measured", "inferred"]).nullable(),
      affectedCount: Count,
      evidenceIds: z.array(z.string().min(1)),
      // Pages (or the site origin) the evidence observations point at. Optional so older files still validate.
      urls: z.array(z.string().url()).optional(),
    }),
  ),
  attention: z.array(z.object({ severity: Severity, source: z.enum(["technical", "geo", "seo"]), text: z.string().min(1), affected: Count })),
  actionPlan: z.array(z.object({ id: z.string().min(1), severity: Severity, count: Count, fix: z.string().min(1), verify: z.string().min(1) })),
  missing: z.array(z.object({ source: z.string().min(1), text: z.string().min(1) })),
});

export type AuditData = z.infer<typeof AuditDataSchema>;

// Schema first, then the rules a schema cannot state. Errors are readable lines; an empty list means valid.
export function validateAuditData(raw: unknown): { ok: true; data: AuditData } | { ok: false; errors: string[] } {
  const parsed = AuditDataSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`) };
  const d = parsed.data;
  const errors: string[] = [];
  const dup = (label: string, ids: string[]) => {
    for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) errors.push(`${label}: duplicate id ${id}`);
  };
  dup("technical.facts", d.technical.facts.map((f) => f.id));
  dup("findings", d.findings.map((f) => `${f.source}:${f.id}`));
  // no evidence, no finding (CLAUDE.md rule 6); information-level items are context, not findings to act on
  d.findings.forEach((f, i) => {
    if (f.severity !== "info" && f.evidenceIds.length === 0) errors.push(`findings.${i} (${f.id}): ${f.severity} finding has no evidence id`);
    if (new Set(f.evidenceIds).size !== f.evidenceIds.length) errors.push(`findings.${i} (${f.id}): repeated evidence id`);
  });
  if ((d.technical.score === null) === (d.technical.withheld === null)) errors.push("technical: exactly one of score and withheld must be set");
  if (d.technical.score === null && d.technical.partialScope !== null) errors.push("technical: partialScope is set but the score is withheld");
  if (d.attention.length !== d.technical.facts.length + d.findings.length) {
    errors.push(`attention: ${d.attention.length} item(s), but ${d.technical.facts.length} fact(s) + ${d.findings.length} finding(s) = ${d.technical.facts.length + d.findings.length}`);
  }
  d.attention.forEach((a, i) => {
    const prev = d.attention[i - 1];
    if (prev && RANK[prev.severity] > RANK[a.severity]) errors.push(`attention.${i}: not ranked by severity (${prev.severity} before ${a.severity})`);
  });
  const facts = new Map(d.technical.facts.map((f) => [f.id, f]));
  d.actionPlan.forEach((p, i) => {
    const fact = facts.get(p.id);
    if (!fact) errors.push(`actionPlan.${i}: no technical fact with id ${p.id}`);
    else if (fact.count !== p.count || fact.severity !== p.severity) errors.push(`actionPlan.${i} (${p.id}): count or severity differs from the fact`);
    if (p.severity === "info") errors.push(`actionPlan.${i} (${p.id}): information-level items are not planned`);
  });
  return errors.length > 0 ? { ok: false, errors } : { ok: true, data: d };
}
