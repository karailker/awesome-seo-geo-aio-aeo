// 30/60/90-day action plan built from the audit data (`awesome-seo plan`). Nothing new is measured: every item is a
// technical fact or a finding of the audit, with its evidence ids. Buckets come from the severity and, inside a bucket,
// the order from the number of pages affected. Both rules are project-defined (docs/SCORING.md).
import { z } from "zod";
import { actionFor } from "../scoring.js";
import type { AuditData } from "./audit-data.js";

const DAYS = { high: 30, medium: 60, low: 90 } as const;
const BUCKETS = [30, 60, 90] as const;
const EVIDENCE_SHOWN = 5;

export const isDate = (text: string): boolean => {
  const time = Date.parse(`${text}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === text;
};
const addDays = (start: string, days: number) => new Date(Date.parse(`${start}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const Day = z.union([z.literal(30), z.literal(60), z.literal(90)]);
const DateText = z.string().refine(isDate, "not a date");

export const PlanDataSchema = z.object({
  kind: z.literal("action-plan"),
  schemaVersion: z.literal(1),
  origin: z.string().url(),
  start: DateText,
  auditGeneratedAt: z.string().datetime(),
  buckets: z.array(z.object({ days: Day, due: DateText })).length(BUCKETS.length),
  items: z.array(
    z.object({
      source: z.enum(["technical", "geo", "seo"]),
      id: z.string().min(1),
      title: z.string().min(1),
      severity: z.enum(["low", "medium", "high"]),
      basis: z.enum(["measured", "inferred"]).nullable(),
      days: Day,
      affected: z.number().int().nonnegative(),
      fix: z.string().min(1),
      verify: z.string().min(1),
      evidenceIds: z.array(z.string().min(1)),
      owner: z.string(), // left empty for the reader to fill in
    }),
  ),
  missing: z.array(z.object({ source: z.string().min(1), text: z.string().min(1) })),
});

export type PlanData = z.infer<typeof PlanDataSchema>;
type Source = Omit<PlanData["items"][number], "days" | "fix" | "verify" | "owner" | "severity"> & { severity: "info" | "low" | "medium" | "high" };

// Every fact and finding of the audit in one shape.
const sources = (audit: AuditData): Source[] => [
  ...audit.technical.facts.map((f) => ({ source: "technical" as const, id: f.id, title: `${f.count} ${f.title}`, severity: f.severity, basis: "measured" as const, affected: f.count, evidenceIds: f.evidenceIds ?? [] })),
  ...audit.findings.map((f) => ({ source: f.source, id: f.id, title: f.title, severity: f.severity, basis: f.basis, affected: f.affectedCount, evidenceIds: f.evidenceIds })),
];

export function buildPlan(audit: AuditData, start: string): PlanData {
  const items = sources(audit)
    .flatMap((s) => (s.severity === "info" ? [] : [{ ...s, severity: s.severity, days: DAYS[s.severity], ...actionFor(s.id), owner: "" }]))
    .sort((a, b) => a.days - b.days || b.affected - a.affected || a.id.localeCompare(b.id));
  return {
    kind: "action-plan",
    schemaVersion: 1,
    origin: audit.meta.origin,
    start,
    auditGeneratedAt: audit.meta.generatedAt,
    buckets: BUCKETS.map((days) => ({ days, due: addDays(start, days) })),
    items,
    missing: audit.missing,
  };
}

// Schema first, then: each item is exactly one fact or finding of the audit and sits in the bucket of its severity.
export function validatePlanData(raw: unknown, audit: AuditData): { ok: true; data: PlanData } | { ok: false; errors: string[] } {
  const parsed = PlanDataSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`) };
  const plan = parsed.data;
  const errors: string[] = [];
  const key = (x: { source: string; id: string }) => `${x.source}:${x.id}`;
  const open = new Map(sources(audit).filter((s) => s.severity !== "info").map((s) => [key(s), s]));
  plan.items.forEach((item, i) => {
    const from = open.get(key(item));
    if (!from) {
      errors.push(`items.${i}: ${key(item)} is not an open finding of the audit, or is listed twice`);
      return;
    }
    open.delete(key(item));
    if (from.severity !== item.severity || from.affected !== item.affected) errors.push(`items.${i} (${item.id}): severity or count differs from the audit`);
    if (from.evidenceIds.join() !== item.evidenceIds.join()) errors.push(`items.${i} (${item.id}): evidence ids differ from the audit`);
    if (item.days !== DAYS[item.severity]) errors.push(`items.${i} (${item.id}): wrong bucket for severity ${item.severity}`);
  });
  for (const missing of open.keys()) errors.push(`items: ${missing} of the audit is not planned`);
  plan.buckets.forEach((b, i) => {
    if (b.days !== BUCKETS[i] || b.due !== addDays(plan.start, b.days)) errors.push(`buckets.${i}: wrong day or due date`);
  });
  return errors.length > 0 ? { ok: false, errors } : { ok: true, data: plan };
}

function evidenceLine(ids: string[]): string {
  if (ids.length === 0) return "no stored observation";
  return `${ids.slice(0, EVIDENCE_SHOWN).join(", ")}${ids.length > EVIDENCE_SHOWN ? ` and ${ids.length - EVIDENCE_SHOWN} more (see --json)` : ""}`;
}

export function renderPlan(plan: PlanData): string {
  return [
    `# 30/60/90-day action plan: ${plan.origin}`,
    "",
    `- Start: ${plan.start}. Built from the audit of ${plan.auditGeneratedAt.slice(0, 10)}.`,
    "- High severity is due in 30 days, medium in 60, low in 90. Inside a period, the item affecting the most pages comes first. These are project-defined rules, not ranking factors of any search engine or AI platform.",
    "",
    ...plan.buckets.flatMap(({ days, due }) => {
      const items = plan.items.filter((i) => i.days === days);
      return [
        `## Days ${days - 29}-${days} (due ${due})`,
        ...(items.length === 0 ? ["- nothing"] : items.flatMap((i) => [
          `- [ ] ${i.title} (${i.id})`,
          `  - Severity ${i.severity}, ${i.basis ?? "measured"}. Affected: ${i.affected}.`,
          `  - Fix: ${i.fix}`,
          `  - Verify: ${i.verify}`,
          `  - Evidence: ${evidenceLine(i.evidenceIds)}`,
          "  - Owner:",
        ])),
        "",
      ];
    }),
    "## Missing data",
    ...(plan.missing.length > 0 ? plan.missing.map((m) => `- (${m.source}) ${m.text}`) : ["- none"]),
    "",
  ].join("\n");
}
