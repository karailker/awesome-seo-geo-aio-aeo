// Merchant API (products). Scope: https://www.googleapis.com/auth/content.
// VERIFY: the API version and paths (products/v1/accounts/{account}/products), the product status fields
// (productStatus.itemLevelIssues), and the page size limit (250) must be checked against current Merchant API
// documentation before relying on them. The project must be linked to the Merchant Center account.
import type { TokenProvider } from "../gsc/auth.js";
import { fromHttpStatus, GscError } from "../gsc/errors.js";

export const MERCHANT_SCOPE = "https://www.googleapis.com/auth/content";
const BASE = "https://merchantapi.googleapis.com/products/v1";
const TIMEOUT_MS = 30_000;
export const MERCHANT_MAX_PAGE = 250; // VERIFY

// VERIFY: productStatus.destinationStatuses and the itemLevelIssues fields below were read from a live response (2026-12-08).
export type MerchantIssue = {
  code: string; severity: string; description: string | null; attribute: string | null;
  reportingContext?: string | null; resolution?: string | null; documentation?: string | null; detail?: string | null; applicableCountries?: string[];
};
export type MerchantDestination = { reportingContext: string; approvedCountries: string[]; disapprovedCountries: string[]; pendingCountries: string[] };
export type MerchantProduct = {
  name: string;
  offerId: string;
  title: string | null;
  link: string | null;
  issues: MerchantIssue[];
  destinations?: MerchantDestination[];
};

export class MerchantClient {
  constructor(
    private readonly tokens: TokenProvider,
    private readonly fetchImpl: typeof fetch,
  ) {}

  async listProducts(account: string, pageSize: number, pageToken?: string): Promise<{ products: MerchantProduct[]; nextPageToken?: string }> {
    const token = await this.tokens.getToken();
    let res: Response;
    try {
      const query = new URLSearchParams({ pageSize: String(pageSize), ...(pageToken ? { pageToken } : {}) });
      res = await this.fetchImpl(`${BASE}/accounts/${account}/products?${query}`, {
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
        throw new GscError("TIMEOUT", "Merchant API request timed out", true);
      }
      throw new GscError("UPSTREAM_ERROR", "Merchant API request failed", true);
    }
    if (!res.ok) throw fromHttpStatus(res.status, "Merchant API");
    const body = (await res.json()) as {
      products?: {
        name: string;
        offerId?: string;
        link?: string;
        productAttributes?: { title?: string; link?: string }; // the live API nests title and link here
        productStatus?: {
          itemLevelIssues?: { code: string; severity?: string; description?: string; attribute?: string; reportingContext?: string; resolution?: string; documentation?: string; detail?: string; applicableCountries?: string[] }[];
          destinationStatuses?: { reportingContext?: string; approvedCountries?: string[]; disapprovedCountries?: string[]; pendingCountries?: string[] }[];
        };
      }[];
      nextPageToken?: string;
    };
    return {
      products: (body.products ?? []).map((p) => ({
        name: p.name,
        offerId: p.offerId ?? "",
        title: p.productAttributes?.title ?? null,
        link: p.productAttributes?.link ?? p.link ?? null,
        issues: (p.productStatus?.itemLevelIssues ?? []).map((i) => ({
          code: i.code,
          severity: i.severity ?? "unknown",
          description: i.description ?? null,
          attribute: i.attribute ?? null,
          reportingContext: i.reportingContext ?? null,
          resolution: i.resolution ?? null,
          documentation: i.documentation ?? null,
          detail: i.detail ?? null,
          applicableCountries: i.applicableCountries ?? [],
        })),
        destinations: (p.productStatus?.destinationStatuses ?? []).map((d) => ({
          reportingContext: d.reportingContext ?? "UNSPECIFIED",
          approvedCountries: d.approvedCountries ?? [],
          disapprovedCountries: d.disapprovedCountries ?? [],
          pendingCountries: d.pendingCountries ?? [],
        })),
      })),
      nextPageToken: body.nextPageToken,
    };
  }
}
