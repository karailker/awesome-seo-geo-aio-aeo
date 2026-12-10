// Merchant tool handlers. Account from the argument or GOOGLE_MERCHANT_ACCOUNT_ID. Return the ToolResult envelope.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { resolveDataOutput, type ToolResult } from "@karailker/awesome-seo-core";
import { GscError } from "../gsc/errors.js";
import { MERCHANT_MAX_PAGE, type MerchantClient, type MerchantProduct } from "./api.js";

export type MerchantClientProvider = () => Promise<MerchantClient>;
type Env = NodeJS.ProcessEnv;

const ok = <T>(data: T, warnings: string[] = []): ToolResult<T> => ({
  ok: true, data, source: "merchant", collectedAt: new Date().toISOString(), warnings, errors: [],
});
const fail = (err: unknown): ToolResult<never> => {
  const e = err instanceof GscError ? err : new GscError("UPSTREAM_ERROR", "Unexpected error", false);
  return { ok: false, source: "merchant", collectedAt: new Date().toISOString(), warnings: [], errors: [{ code: e.code, message: e.message, retryable: e.retryable }] };
};

function account(input: { account?: string }, env: Env): string {
  const a = input.account ?? env.GOOGLE_MERCHANT_ACCOUNT_ID;
  if (!a || !/^\d+$/.test(a)) throw new GscError("INVALID_INPUT", "Merchant account ID is not set (numeric). Set GOOGLE_MERCHANT_ACCOUNT_ID.", false);
  return a;
}

export async function listProducts(getClient: MerchantClientProvider, input: { account?: string; page_size: number }, env: Env = process.env) {
  try {
    if (input.page_size < 1 || input.page_size > MERCHANT_MAX_PAGE) throw new GscError("INVALID_INPUT", `page_size must be 1 to ${MERCHANT_MAX_PAGE}`, false);
    const acct = account(input, env);
    const page = await (await getClient()).listProducts(acct, input.page_size);
    return ok({ account: acct, count: page.products.length, products: page.products.map((p) => ({ name: p.name, offerId: p.offerId, title: p.title, link: p.link, issueCount: p.issues.length })), nextPageToken: page.nextPageToken ?? null });
  } catch (err) {
    return fail(err);
  }
}

// Issues grouped by code. Each group lists the products (ID, offer ID, URL) it affects, so the report can cite them.
// Pages read when listing issues (page_size products each). A catalogue larger than this is reported as partial.
export const MAX_PAGES = 20;

type GroupProduct = { name: string; offerId: string; title: string | null; link: string | null };
type IssueGroup = {
  code: string; severity: string; description: string | null; documentation: string | null; resolution: string | null;
  productCount: number; contexts: string[]; byContext: { reportingContext: string; severity: string; productCount: number }[];
  products: GroupProduct[];
};

export function groupIssues(products: MerchantProduct[]): IssueGroup[] {
  const groups = new Map<string, IssueGroup & { ctx: Map<string, { severity: string; names: Set<string> }> }>();
  for (const p of products) {
    for (const issue of p.issues) {
      const g = groups.get(issue.code) ?? { code: issue.code, severity: issue.severity, description: issue.description, documentation: null, resolution: null, productCount: 0, contexts: [], byContext: [], products: [] as GroupProduct[], ctx: new Map() };
      g.documentation ??= issue.documentation ?? null;
      g.resolution ??= issue.resolution ?? null;
      // The API repeats an issue code once per destination or country. A product is listed once per code.
      if (!g.products.some((x) => x.name === p.name)) g.products.push({ name: p.name, offerId: p.offerId, title: p.title, link: p.link });
      const context = issue.reportingContext ?? "UNSPECIFIED";
      const c = g.ctx.get(context) ?? { severity: issue.severity, names: new Set<string>() };
      c.names.add(p.name);
      g.ctx.set(context, c);
      groups.set(issue.code, g);
    }
  }
  return [...groups.values()]
    .map(({ ctx, ...g }) => ({
      ...g,
      productCount: g.products.length,
      contexts: [...ctx.keys()],
      byContext: [...ctx].map(([reportingContext, c]) => ({ reportingContext, severity: c.severity, productCount: c.names.size })),
    }))
    .sort((a, b) => b.productCount - a.productCount);
}

// Per reporting context (FREE_LISTINGS, SHOPPING_ADS, DEMAND_GEN_ADS, ... any context the API returns): distinct
// products with a disapproved country. A product disapproved on ad surfaces only, with free listings fine, is listed apart.
// productDestinations lists only products that are not approved everywhere, to keep the result small.
export function destinationSummary(products: MerchantProduct[]) {
  const disapprovedProductsByContext: Record<string, number> = {};
  const productDestinations: { name: string; offerId: string; destinations: Record<string, "approved" | "pending" | "disapproved"> }[] = [];
  const adOnly: { name: string; offerId: string }[] = [];
  let withDestinations = 0;
  for (const p of products) {
    if (!p.destinations?.length) continue;
    withDestinations += 1;
    const destinations: Record<string, "approved" | "pending" | "disapproved"> = {};
    for (const d of p.destinations) destinations[d.reportingContext] = d.disapprovedCountries.length ? "disapproved" : d.pendingCountries.length ? "pending" : "approved";
    const rejected = Object.keys(destinations).filter((c) => destinations[c] === "disapproved");
    for (const c of rejected) disapprovedProductsByContext[c] = (disapprovedProductsByContext[c] ?? 0) + 1;
    if (rejected.length && destinations.FREE_LISTINGS !== "disapproved") adOnly.push({ name: p.name, offerId: p.offerId });
    if (Object.values(destinations).some((v) => v !== "approved")) productDestinations.push({ name: p.name, offerId: p.offerId, destinations });
  }
  return { productsWithDestinations: withDestinations, disapprovedProductsByContext, rejectedOnlyOnAdSurfaces: { count: adOnly.length, products: adOnly }, productDestinations };
}

// The tool result stays under about 100,000 characters (Claude Code saves larger ones to a file). Product lists per
// group are cut here; the file written for output_path keeps them whole.
export const MAX_PRODUCTS_PER_GROUP = 40;
const MAX_AD_ONLY_LISTED = 100;

export async function listProductIssues(getClient: MerchantClientProvider, input: { account?: string; page_size: number; output_path?: string }, env: Env = process.env) {
  try {
    if (input.page_size < 1 || input.page_size > MERCHANT_MAX_PAGE) throw new GscError("INVALID_INPUT", `page_size must be 1 to ${MERCHANT_MAX_PAGE}`, false);
    const acct = account(input, env);
    // Follow nextPageToken so the groups cover the whole catalogue, up to MAX_PAGES pages.
    const client = await getClient();
    const products: MerchantProduct[] = [];
    let token: string | undefined;
    let pages = 0;
    do {
      const page = await client.listProducts(acct, input.page_size, token);
      products.push(...page.products);
      token = page.nextPageToken;
      pages += 1;
    } while (token && pages < MAX_PAGES);
    const warnings = token ? [`Stopped after ${pages} pages (${products.length} products); more pages exist, so the issue groups are partial.`] : [];
    const full = { account: acct, productsRead: products.length, issueGroups: groupIssues(products), ...destinationSummary(products) };
    // A refused or failing save never loses the result: it becomes a warning.
    let target: string | undefined;
    if (input.output_path) {
      try {
        target = resolveDataOutput(input.output_path, ".json", env);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, JSON.stringify(ok(full, warnings)), "utf8");
      } catch (err) {
        warnings.push(`Result not saved: ${err instanceof Error ? err.message : "write failed"}`);
        target = undefined;
      }
    }
    const cut = full.issueGroups.filter((g) => g.products.length > MAX_PRODUCTS_PER_GROUP).length;
    const capped = {
      ...full,
      issueGroups: full.issueGroups.map((g) => ({ ...g, products: g.products.slice(0, MAX_PRODUCTS_PER_GROUP) })),
      rejectedOnlyOnAdSurfaces: { ...full.rejectedOnlyOnAdSurfaces, products: full.rejectedOnlyOnAdSurfaces.products.slice(0, MAX_AD_ONLY_LISTED) },
    };
    if (cut) warnings.push(`${cut} issue group(s) list only their first ${MAX_PRODUCTS_PER_GROUP} products here; productCount has the real number.${target ? "" : " Pass output_path to save the full list."}`);
    return { ...ok(capped, warnings), ...(target ? { savedTo: target } : {}) };
  } catch (err) {
    return fail(err);
  }
}
