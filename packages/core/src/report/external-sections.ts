// Sections of the full audit built from saved tool results that are not stored as observations: performance (PSI,
// CrUX, local Lighthouse) and Merchant Center issues. They report measured values and make no findings.
// Lab and field values stay in separate columns (CLAUDE.md rule 5). Anything unreadable or failed is missing data.
type Section = { lines: string[]; missing: string[] };

type ToolResult = {
  ok?: boolean;
  source?: string;
  collectedAt?: string;
  warnings?: string[];
  errors?: { code?: string }[];
  data?: Record<string, unknown> | null;
};

// A saved result is the tool's JSON envelope, or the list of text blocks that wraps it.
function parseResult(text: string): ToolResult | null {
  try {
    const value = JSON.parse(text) as unknown;
    const block = Array.isArray(value) ? (value[0] as { text?: string } | undefined)?.text : undefined;
    const result = (block ? JSON.parse(block) : value) as ToolResult;
    return result && typeof result === "object" && !Array.isArray(result) ? result : null;
  } catch {
    return null;
  }
}

const failure = (label: string, result: ToolResult) => `${label} (${result.source ?? "unknown source"}): ${result.errors?.[0]?.code ?? "failed"}, no values.`;

export function performanceSection(files: string[]): Section {
  if (files.length === 0) return { lines: [], missing: ["Performance: no PageSpeed Insights or CrUX result file given, so lab and field values are not part of this report. Set PAGESPEED_API_KEY and CRUX_API_KEY from docs/CREDENTIALS.md. Local Lighthouse runs only when Chrome is installed."] };
  const missing: string[] = [];
  const lab: string[] = [];
  const field: string[] = [];
  for (const text of files) {
    const result = parseResult(text);
    if (!result) {
      missing.push("Performance: a result file could not be read.");
      continue;
    }
    if (!result.ok || !result.data) {
      missing.push(failure("Performance", result));
      continue;
    }
    const data = result.data as { url?: string; target?: { url?: string; origin?: string }; strategy?: string; formFactor?: string; available?: boolean; series?: unknown; lab?: Record<string, unknown>; field?: Record<string, unknown> };
    // PSI names the page as data.url; CrUX names what was asked as data.target.
    const name = data.url ?? data.target?.url ?? (data.target?.origin ? `${data.target.origin} (origin)` : "unknown");
    const label = `Performance (${result.source ?? "unknown source"})`;
    if (data.series !== undefined) {
      missing.push(`${label}: the weekly history of ${name} is not shown in this report.`);
      continue;
    }
    if (data.available === false) {
      missing.push(`${label}: ${name} is not in the CrUX dataset (too little traffic), so it has no field values.`);
      continue;
    }
    const flat = data as unknown as Record<string, unknown>;
    // Values are looked up by their lab_ / field_ names, whether the tool nests them or not.
    const pick = (key: string, digits = 0): string => {
      const value = data.lab?.[key] ?? data.field?.[key] ?? flat[key];
      return typeof value === "number" ? String(Number(value.toFixed(digits))) : "-";
    };
    const source = [result.source, data.strategy ?? data.formFactor].filter(Boolean).join(", ");
    const labValues = [pick("lab_performance_score"), pick("lab_lcp_ms"), pick("lab_tbt_ms"), pick("lab_cls", 3)];
    const fieldValues = [pick("field_lcp_p75_ms"), pick("field_inp_p75_ms"), pick("field_cls_p75", 3)];
    const known = (values: string[]) => values.some((v) => v !== "-");
    if (known(labValues)) lab.push(`| ${[name, source, ...labValues].join(" | ")} |`);
    if (known(fieldValues)) field.push(`| ${[name, source, ...fieldValues].join(" | ")} |`);
    if (!known(labValues) && !known(fieldValues)) missing.push(`${label}: ${name} returned no values this report knows.`);
  }
  if (lab.length === 0 && field.length === 0) return { lines: [], missing };
  return {
    lines: [
      "## Performance",
      "- Lab values come from one run each and vary between runs. Field values may describe the whole origin rather than the page.",
      "",
      ...(lab.length > 0 ? ["### Lab (one run each)", "", "| URL | Source | lab score | lab LCP ms | lab TBT ms | lab CLS |", "|---|---|---|---|---|---|", ...lab, ""] : []),
      ...(field.length > 0 ? ["### Field (p75 of real visits)", "", "| URL | Source | field p75 LCP ms | field p75 INP ms | field p75 CLS |", "|---|---|---|---|---|", ...field, ""] : []),
    ],
    missing,
  };
}

type IssueGroup = { code: string; severity: string; description: string | null; productCount?: number; contexts?: string[]; products: { name: string }[] };
type MerchantData = {
  productsRead?: number;
  issueGroups?: IssueGroup[];
  disapprovedProductsByContext?: Record<string, number>;
  rejectedOnlyOnAdSurfaces?: { count: number };
};

// Free listings and Shopping ads lead; any other context follows in name order.
const LEADING_CONTEXTS = ["FREE_LISTINGS", "SHOPPING_ADS"];
const contextOrder = (names: string[]) => [...LEADING_CONTEXTS.filter((c) => names.includes(c)), ...names.filter((c) => !LEADING_CONTEXTS.includes(c)).sort()];

export function merchantSection(file: string | undefined): Section {
  if (file === undefined) return { lines: [], missing: ["Merchant Center: no result file given, so feed issues are not part of this report. Set GOOGLE_SERVICE_ACCOUNT_KEY_FILE and the Merchant account id from docs/CREDENTIALS.md."] };
  const result = parseResult(file);
  if (!result) return { lines: [], missing: ["Merchant Center: the result file could not be read."] };
  const data = result.data as MerchantData | null | undefined;
  if (!result.ok || !data?.issueGroups) return { lines: [], missing: [failure("Merchant Center", result)] };
  const cell = (value: string | null) => (value ?? "-").replace(/\|/g, "/");
  const missing = (result.warnings ?? []).map((w) => `Merchant Center: ${w}`);
  const byContext = data.disapprovedProductsByContext;
  const count = (g: IssueGroup) => g.productCount ?? g.products.length;
  if (!byContext) {
    const disapproved = new Set(data.issueGroups.filter((g) => g.severity === "DISAPPROVED").flatMap((g) => g.products.map((p) => p.name)));
    return {
      lines: [
        "## Merchant Center",
        `- Products read: ${data.productsRead ?? "unknown"}. Products with a DISAPPROVED issue: ${disapproved.size}.`,
        `- Collected: ${result.collectedAt ?? "unknown"}.`,
        "",
        "| Issue code | Severity | Description | Products |",
        "|---|---|---|---|",
        ...data.issueGroups.map((g) => `| ${cell(g.code)} | ${cell(g.severity)} | ${cell(g.description)} | ${count(g)} |`),
        "",
      ],
      missing: [...missing, "Merchant Center: destinations are unknown in this result (saved before per-destination data), so the DISAPPROVED count mixes free listings and ad surfaces."],
    };
  }
  return {
    lines: [
      "## Merchant Center",
      `- Products read: ${data.productsRead ?? "unknown"}. Collected: ${result.collectedAt ?? "unknown"}.`,
      "",
      "Distinct disapproved products per reporting context (a product can be disapproved in several):",
      "",
      "| Reporting context | Disapproved products |",
      "|---|---|",
      ...contextOrder(Object.keys(byContext)).map((c) => `| ${cell(c)} | ${byContext[c]} |`),
      "",
      `- Disapproved only on ad surfaces, with free listings not disapproved: ${data.rejectedOnlyOnAdSurfaces?.count ?? 0}.`,
      "",
      "| Issue code | Severity | Description | Products | Reporting contexts |",
      "|---|---|---|---|---|",
      ...data.issueGroups.map((g) => `| ${cell(g.code)} | ${cell(g.severity)} | ${cell(g.description)} | ${count(g)} | ${cell(contextOrder(g.contexts ?? []).join(", ") || null)} |`),
      "",
      "A product count for an issue code covers every context listed for it. It is not the number of products lost on free listings; use the first table for that.",
      "",
    ],
    missing,
  };
}
