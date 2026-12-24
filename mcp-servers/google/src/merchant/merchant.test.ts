// Most fixtures below are hand-written from the documented product shape. The LIVE_SHAPE fixture follows a response
// recorded from a live Merchant Center account (link and title nested under productAttributes).
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TokenProvider, type ServiceAccount } from "../gsc/auth.js";
import { MERCHANT_SCOPE, MerchantClient } from "./api.js";
import { MAX_PAGES } from "./tools.js";
import { groupIssues, listProductIssues, listProducts } from "./tools.js";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const SA: ServiceAccount = {
  client_email: "gsc@example.iam.gserviceaccount.com",
  private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  token_uri: "https://oauth2.googleapis.com/token",
};
const ACCOUNT = "123456789";
const env = { GOOGLE_MERCHANT_ACCOUNT_ID: ACCOUNT } as NodeJS.ProcessEnv;

const PRODUCTS = {
  products: [
    { name: "accounts/1/products/online~en~A", offerId: "A", link: "https://shop.example/a", productStatus: { itemLevelIssues: [{ code: "missing_gtin", severity: "error", description: "GTIN is missing", attribute: "gtin" }] } },
    { name: "accounts/1/products/online~en~B", offerId: "B", link: "https://shop.example/b", productStatus: { itemLevelIssues: [{ code: "missing_gtin", severity: "error", attribute: "gtin" }, { code: "image_link_broken", severity: "warning" }] } },
    { name: "accounts/1/products/online~en~C", offerId: "C", link: "https://shop.example/c" },
  ],
};

function client(handler: (url: string) => Response) {
  const impl = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url === SA.token_uri) return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
    return handler(url);
  }) as typeof fetch;
  return new MerchantClient(new TokenProvider(SA, MERCHANT_SCOPE, impl), impl);
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

// Shape recorded from the live Merchant API (products/v1): link and title sit under productAttributes, and the same
// issue code repeats once per destination or country.
const LIVE_SHAPE = {
  products: [
    {
      name: "accounts/1/products/tr~TRY_1~A", offerId: "A",
      productAttributes: { title: "Product A", link: "https://shop.example/a" },
      productStatus: { itemLevelIssues: [
        { code: "weapons_policy", severity: "DISAPPROVED", description: "Weapons" },
        { code: "weapons_policy", severity: "DISAPPROVED", description: "Weapons" },
        { code: "weapons_policy", severity: "DISAPPROVED", description: "Weapons" },
      ] },
    },
    {
      name: "accounts/1/products/tr~TRY_1~B", offerId: "B",
      productAttributes: { title: "Product B", link: "https://shop.example/b" },
      productStatus: { itemLevelIssues: [{ code: "weapons_policy", severity: "DISAPPROVED", description: "Weapons" }] },
    },
  ],
};

describe("Merchant live response shape", () => {
  it("reads the product link and title from productAttributes", async () => {
    const c = client(() => json(LIVE_SHAPE));

    const page = await c.listProducts(ACCOUNT, 10);

    expect(page.products[0]).toMatchObject({ offerId: "A", link: "https://shop.example/a", title: "Product A" });
  });

  it("lists each affected product once per issue code, however many times the code repeats", async () => {
    const c = client(() => json(LIVE_SHAPE));

    const result = await listProductIssues(async () => c, { account: ACCOUNT, page_size: 10 }, env);

    const group = (result as { data: { issueGroups: { code: string; products: { offerId: string }[] }[] } }).data.issueGroups[0];
    expect(group?.code).toBe("weapons_policy");
    expect(group?.products.map((p) => p.offerId)).toEqual(["A", "B"]);
  });
});

describe("Merchant pagination", () => {
  const product = (n: number) => ({
    name: `accounts/1/products/p${n}`, offerId: `o${n}`, productAttributes: { title: `T${n}`, link: `https://shop.example/${n}` },
    productStatus: { itemLevelIssues: [{ code: "policy", severity: "DISAPPROVED" }] },
  });

  it("reads every page of products when listing issues and reports the total read", async () => {
    // Given: three pages of two products each, linked by nextPageToken
    const seen: string[] = [];
    const c = client((url) => {
      seen.push(url);
      const token = new URL(url).searchParams.get("pageToken");
      if (token === null) return json({ products: [product(1), product(2)], nextPageToken: "t2" });
      if (token === "t2") return json({ products: [product(3), product(4)], nextPageToken: "t3" });
      return json({ products: [product(5), product(6)] });
    });

    // When
    const result = (await listProductIssues(async () => c, { account: ACCOUNT, page_size: 2 }, env)) as { data: { productsRead: number; issueGroups: { products: unknown[] }[] }; warnings: string[] };

    // Then
    expect(seen).toHaveLength(3);
    expect(result.data.productsRead).toBe(6);
    expect(result.data.issueGroups[0]?.products).toHaveLength(6);
    expect(result.warnings).toEqual([]);
  });

  it("stops at the page limit and says the result is partial", async () => {
    const c = client(() => json({ products: [product(1)], nextPageToken: "more" }));

    const result = (await listProductIssues(async () => c, { account: ACCOUNT, page_size: 1 }, env)) as { data: { productsRead: number }; warnings: string[] };

    expect(result.data.productsRead).toBe(MAX_PAGES);
    expect(result.warnings[0]).toContain("Stopped after");
  });
});

describe("Merchant HTTP errors", () => {
  it("names the Merchant API, not Search Console, when it returns an error status", async () => {
    const c = client(() => json({}, 401));

    await expect(c.listProducts(ACCOUNT, 10)).rejects.toMatchObject({
      code: "AUTH_EXPIRED",
      message: expect.stringMatching(/^Merchant API returned HTTP 401\. .*auth login google/),
    });
  });
});

describe("Merchant products and issues", () => {
  it("groups issues by code with the affected products and URLs", () => {
    const grouped = groupIssues(
      PRODUCTS.products.map((p) => ({
        name: p.name, offerId: p.offerId, link: p.link,
        issues: (p.productStatus?.itemLevelIssues ?? []).map((i) => ({ code: i.code, severity: i.severity, description: null, attribute: null })),
      })),
    );
    expect(grouped[0]).toMatchObject({ code: "missing_gtin", severity: "error" });
    expect(grouped[0]?.products.map((x) => x.link)).toEqual(["https://shop.example/a", "https://shop.example/b"]);
    expect(grouped[1]?.code).toBe("image_link_broken");
  });

  it("lists product issue groups for the configured account", async () => {
    const c = client((url) => {
      expect(url).toContain(`/accounts/${ACCOUNT}/products?pageSize=250`);
      return json(PRODUCTS);
    });

    const r = await listProductIssues(async () => c, { page_size: 250 }, env);

    expect(r.ok).toBe(true);
    expect((r.data as { productsRead: number }).productsRead).toBe(3);
  });

  it("lists products with issue counts", async () => {
    const c = client(() => json(PRODUCTS));

    const r = await listProducts(async () => c, { page_size: 100 }, env);

    expect((r.data as { products: { issueCount: number }[] }).products.map((p) => p.issueCount)).toEqual([1, 2, 0]);
  });

  it("refuses to run without an account ID, before any request", async () => {
    let called = false;
    const c = client(() => { called = true; return json({}); });

    const r = await listProducts(async () => c, { page_size: 10 }, {} as NodeJS.ProcessEnv);

    expect(r.errors[0]?.code).toBe("INVALID_INPUT");
    expect(called).toBe(false);
  });

  it("maps 401 from the Merchant API (project not linked) to AUTH_EXPIRED", async () => {
    const c = client(() => json({ error: { message: "not registered" } }, 401));

    const r = await listProducts(async () => c, { page_size: 10 }, env);

    expect(r.errors[0]?.code).toBe("AUTH_EXPIRED");
  });
});

// Field names as the live Merchant API returns them (productStatus.destinationStatuses, itemLevelIssues). Account 1234567890.
describe("Merchant destinations", () => {
  const issue = (code: string, reportingContext: string) => ({
    code, severity: "DISAPPROVED", resolution: "merchant_action", reportingContext, description: `${code} text`, detail: "d",
    documentation: `https://support.example/${code}`, applicableCountries: ["TR"],
  });
  const dest = (reportingContext: string, status: "approved" | "disapproved" | "pending") => ({ reportingContext, [`${status}Countries`]: ["TR"] });
  const item = (id: string, destinationStatuses: unknown[], itemLevelIssues: unknown[] = []) => ({
    name: `accounts/1234567890/products/tr~TRY_1~${id}`, offerId: id, productAttributes: { title: id, link: `https://shop.example/${id}` },
    productStatus: { destinationStatuses, itemLevelIssues },
  });
  const FIXTURE = {
    products: [
      item("both", [dest("FREE_LISTINGS", "disapproved"), dest("SHOPPING_ADS", "disapproved")], [issue("weapons_policy", "FREE_LISTINGS"), issue("weapons_policy", "SHOPPING_ADS")]),
      item("adsonly", [dest("FREE_LISTINGS", "approved"), dest("DEMAND_GEN_ADS", "disapproved"), dest("VIDEO_ADS", "disapproved")], [issue("image_policy", "DEMAND_GEN_ADS"), issue("image_policy", "VIDEO_ADS")]),
      item("fine", [dest("FREE_LISTINGS", "approved"), dest("SHOPPING_ADS", "approved")]),
      item("newctx", [dest("FREE_LISTINGS", "approved"), dest("SOME_NEW_SURFACE", "disapproved")], [issue("new_policy", "SOME_NEW_SURFACE")]),
    ],
  };
  type Result = { data: {
    issueGroups: { code: string; documentation: string; resolution: string; productCount: number; byContext: { reportingContext: string; productCount: number }[] }[];
    disapprovedProductsByContext: Record<string, number>;
    rejectedOnlyOnAdSurfaces: { count: number; products: { offerId: string }[] };
    productDestinations: { offerId: string; destinations: Record<string, string> }[];
  }; warnings: string[]; savedTo?: string };
  const run = async (body: unknown, input: { output_path?: string } = {}, e: NodeJS.ProcessEnv = env) =>
    (await listProductIssues(async () => client(() => json(body)), { account: ACCOUNT, page_size: 250, ...input }, e)) as unknown as Result;

  it("counts distinct disapproved products per reporting context, including contexts it does not know", async () => {
    const { data } = await run(FIXTURE);

    expect(data.disapprovedProductsByContext).toEqual({ FREE_LISTINGS: 1, SHOPPING_ADS: 1, DEMAND_GEN_ADS: 1, VIDEO_ADS: 1, SOME_NEW_SURFACE: 1 });
  });

  it("lists products rejected only on ad surfaces apart from those rejected on free listings", async () => {
    const { data } = await run(FIXTURE);

    expect(data.rejectedOnlyOnAdSurfaces.products.map((p) => p.offerId)).toEqual(["adsonly", "newctx"]);
    expect(data.rejectedOnlyOnAdSurfaces.count).toBe(2);
  });

  it("gives each non-approved product its destination statuses and leaves approved products out", async () => {
    const { data } = await run(FIXTURE);

    expect(data.productDestinations.map((p) => p.offerId)).toEqual(["both", "adsonly", "newctx"]);
    expect(data.productDestinations[0]?.destinations).toEqual({ FREE_LISTINGS: "disapproved", SHOPPING_ADS: "disapproved" });
  });

  it("splits each issue group by reporting context and keeps documentation and resolution", async () => {
    const { data } = await run(FIXTURE);

    const group = data.issueGroups.find((g) => g.code === "image_policy");
    expect(group).toMatchObject({ documentation: "https://support.example/image_policy", resolution: "merchant_action", productCount: 1 });
    expect(group?.byContext).toEqual([{ reportingContext: "DEMAND_GEN_ADS", severity: "DISAPPROVED", productCount: 1 }, { reportingContext: "VIDEO_ADS", severity: "DISAPPROVED", productCount: 1 }]);
  });

  it("still returns the old fields for a response without destinationStatuses", async () => {
    const { data } = await run(LIVE_SHAPE);

    expect(data.issueGroups[0]).toMatchObject({ code: "weapons_policy", productCount: 2 });
    expect(data.disapprovedProductsByContext).toEqual({});
    expect(data.productDestinations).toEqual([]);
  });

  describe("with a large catalogue", () => {
    const many = { products: Array.from({ length: 400 }, (_, n) => item(`offer-${n}-${"x".repeat(20)}`, [dest("FREE_LISTINGS", "disapproved"), dest("SHOPPING_ADS", "disapproved")], [issue("weapons_policy", "FREE_LISTINGS"), issue("weapons_policy", "SHOPPING_ADS"), issue("image_policy", "SHOPPING_ADS")])) };

    it("stays under 100,000 characters, caps products per group and says so", async () => {
      const result = await run(many);

      expect(JSON.stringify(result).length).toBeLessThan(100_000);
      expect(result.data.issueGroups[0]?.productCount).toBe(400);
      expect(result.warnings.join(" ")).toContain("first 40 products");
    });

    it("saves the uncapped result under the data directory when output_path is given", async () => {
      const dir = mkdtempSync(join(tmpdir(), "merchant-"));

      const result = await run(many, { output_path: "merchant/issues.json" }, { ...env, AWESOME_SEO_DATA_DIR: dir });

      const saved = JSON.parse(readFileSync(join(dir, "merchant", "issues.json"), "utf8")) as { data: { issueGroups: { products: unknown[] }[] } };
      expect(result.savedTo).toBe(join(dir, "merchant", "issues.json"));
      expect(saved.data.issueGroups[0]?.products).toHaveLength(400);
    });

    it("returns the result with a warning when the output path is refused", async () => {
      const result = await run(many, { output_path: "../escape.json" });

      expect(result.data.issueGroups.length).toBeGreaterThan(0);
      expect(result.warnings.join(" ")).toContain("Result not saved");
    });
  });
});
