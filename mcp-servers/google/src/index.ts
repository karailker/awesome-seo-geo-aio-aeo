#!/usr/bin/env node
// google MCP server: Search Console (P3) and GA4 Data API (P7). Merchant Center comes later.
import { createRequire } from "node:module";
import { capabilitiesPayload, gatedWrite, googleTokens, healthPayload, loadProjectEnv, SEARCH_CONSOLE_WRITE_SCOPE, serveMcp, z, type StubServerConfig } from "@karailker/awesome-seo-core";
import { SEARCH_CONSOLE_READONLY_SCOPE } from "./gsc/auth.js";
import { GscClient } from "./gsc/client.js";
import { inspectUrl, listProperties, listSitemaps, searchAnalytics, submitSitemap, type ClientProvider } from "./gsc/tools.js";
import { GA4_SCOPE, Ga4Client } from "./ga4/api.js";
import { ga4Metadata, ga4RunReport, type Ga4ClientProvider } from "./ga4/tools.js";
import { MERCHANT_SCOPE, MerchantClient } from "./merchant/api.js";
import { listProductIssues, listProducts, type MerchantClientProvider } from "./merchant/tools.js";

// Any one of these connects Google.
const CREDENTIAL_VARS = ["GOOGLE_SERVICE_ACCOUNT_KEY_FILE", "GOOGLE_OAUTH_TOKEN_FILE", "GOOGLE_IMPERSONATE_SERVICE_ACCOUNT"];

// Credentials come from the project's .env (AWESOME_SEO_ENV_FILE, set by the plugin). Only warnings are printed.
for (const w of loadProjectEnv(process.env.AWESOME_SEO_ENV_FILE).warnings) console.error(`awesome-seo: ${w}`);

const { version } = createRequire(import.meta.url)("../package.json") as { version: string };

const CONFIG: StubServerConfig = {
  prefix: "google",
  name: "google",
  version,
  credentialVars: CREDENTIAL_VARS,
  tools: [
    { name: "google_health", access: "read", credentials: [] },
    { name: "google_capabilities", access: "read", credentials: [] },
    { name: "google_gsc_list_properties", access: "read", credentials: CREDENTIAL_VARS },
    { name: "google_gsc_search_analytics", access: "read", credentials: CREDENTIAL_VARS },
    { name: "google_gsc_inspect_url", access: "read", credentials: CREDENTIAL_VARS },
    { name: "google_gsc_list_sitemaps", access: "read", credentials: CREDENTIAL_VARS },
    { name: "google_ga4_get_metadata", access: "read", credentials: CREDENTIAL_VARS },
    { name: "google_ga4_run_report", access: "read", credentials: CREDENTIAL_VARS },
    { name: "google_gsc_submit_sitemap", access: "write", credentials: CREDENTIAL_VARS },
    { name: "google_merchant_list_products", access: "read", credentials: CREDENTIAL_VARS },
    { name: "google_merchant_list_product_issues", access: "read", credentials: CREDENTIAL_VARS },
  ],
};

// Each source uses its own scope and token. Built on first use, so health and capabilities work without credentials.
// The sign-in or key is chosen by core: GOOGLE_OAUTH_TOKEN_FILE or GOOGLE_SERVICE_ACCOUNT_KEY_FILE.
const tokens = (scope: string) => googleTokens(process.env, scope);

let client: GscClient | null = null;
const getClient: ClientProvider = async () => (client ??= new GscClient(tokens(SEARCH_CONSOLE_READONLY_SCOPE), fetch));

// Write client (P10): used only by google_gsc_submit_sitemap after the approval gate.
let writeClient: GscClient | null = null;
const getWriteClient: ClientProvider = async () => (writeClient ??= new GscClient(tokens(SEARCH_CONSOLE_WRITE_SCOPE), fetch));

let ga4: Ga4Client | null = null;
const getGa4Client: Ga4ClientProvider = async () => (ga4 ??= new Ga4Client(tokens(GA4_SCOPE), fetch));

let merchant: MerchantClient | null = null;
const getMerchantClient: MerchantClientProvider = async () => (merchant ??= new MerchantClient(tokens(MERCHANT_SCOPE), fetch));

const asText = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }] });
const siteSchema = z.string().min(1).describe("Property identifier, e.g. sc-domain:example.com or https://example.com/");

serveMcp(CONFIG.name, CONFIG.version, (server) => {
  server.registerTool(
    "google_health",
    { description: "Process status and configuration presence. Never returns secret values.", inputSchema: {} },
    async () => asText(healthPayload(CONFIG)),
  );
  server.registerTool(
    "google_capabilities",
    { description: "List of tools, whether each is read or write, and credentials each requires.", inputSchema: {} },
    async () => asText(capabilitiesPayload(CONFIG)),
  );
  server.registerTool(
    "google_gsc_list_properties",
    { description: "Search Console properties the connected account can access, with permission level.", inputSchema: {} },
    async () => asText(await listProperties(getClient)),
  );
  server.registerTool(
    "google_gsc_search_analytics",
    {
      description:
        "Search analytics rows for a property and date range, written as JSONL to output_path under the data directory. Ingest the file with core.",
      inputSchema: {
        site: siteSchema,
        start_date: z.string().describe("YYYY-MM-DD"),
        end_date: z.string().describe("YYYY-MM-DD"),
        dimensions: z.array(z.enum(["page", "query", "country", "device"])).min(1),
        row_limit: z.number().int().min(1).max(25000).default(1000),
        output_path: z.string().min(1).describe("Relative to the data directory, ends in .jsonl"),
      },
    },
    async (args) => asText(await searchAnalytics(getClient, args)),
  );
  server.registerTool(
    "google_gsc_inspect_url",
    {
      description: "URL Inspection: index status and crawl info for one URL in a property.",
      inputSchema: { site: siteSchema, url: z.string().url() },
    },
    async (args) => asText(await inspectUrl(getClient, args)),
  );
  server.registerTool(
    "google_gsc_submit_sitemap",
    {
      description: "WRITE: submit a sitemap to Search Console. Requires an approved proposal for this exact site and feedpath (approval gate).",
      inputSchema: { site: siteSchema, feedpath: z.string().url().describe("Sitemap URL") },
    },
    async (args) => asText(await gatedWrite({ actionType: "gsc_submit_sitemap", target: args.site, payload: args }, () => submitSitemap(getWriteClient, args))),
  );
  server.registerTool(
    "google_gsc_list_sitemaps",
    { description: "Sitemaps registered for a property, with status.", inputSchema: { site: siteSchema } },
    async (args) => asText(await listSitemaps(getClient, args)),
  );
  server.registerTool(
    "google_ga4_get_metadata",
    {
      description: "GA4 dimension and metric names available for a property.",
      inputSchema: { property_id: z.string().regex(/^\d+$/).describe("GA4 property ID, numeric") },
    },
    async (args) => asText(await ga4Metadata(getGa4Client, args)),
  );
  server.registerTool(
    "google_ga4_run_report",
    {
      description:
        "GA4 aggregated report for a property and date range, written as JSONL to output_path under the data directory. Individual-user dimensions (userId, clientId, sessionId) are refused.",
      inputSchema: {
        property_id: z.string().regex(/^\d+$/),
        start_date: z.string().describe("YYYY-MM-DD"),
        end_date: z.string().describe("YYYY-MM-DD"),
        dimensions: z.array(z.string()).max(9).default([]).describe("e.g. sessionDefaultChannelGroup, pagePath"),
        metrics: z.array(z.string()).min(1).max(10).describe("e.g. sessions, totalUsers, conversions"),
        limit: z.number().int().min(1).max(100000).default(1000),
        output_path: z.string().min(1).describe("Relative to the data directory, ends in .jsonl"),
      },
    },
    async (args) => asText(await ga4RunReport(getGa4Client, args)),
  );
  server.registerTool(
    "google_merchant_list_products",
    {
      description: "Merchant Center products for an account (numeric ID, or GOOGLE_MERCHANT_ACCOUNT_ID). Read-only.",
      inputSchema: { account: z.string().regex(/^\d+$/).optional(), page_size: z.number().int().min(1).max(250).default(100) },
    },
    async (args) => asText(await listProducts(getMerchantClient, args)),
  );
  server.registerTool(
    "google_merchant_list_product_issues",
    {
      description: "Merchant Center product issues grouped by code (with the affected products, URLs, and issues split by reporting context), plus distinct disapproved products per reporting context. Read-only.",
      inputSchema: {
        account: z.string().regex(/^\d+$/).optional(),
        page_size: z.number().int().min(1).max(250).default(250),
        output_path: z.string().optional().describe("Also save the full result to this .json file under data/, e.g. merchant/issues.json"),
      },
    },
    async (args) => asText(await listProductIssues(getMerchantClient, args)),
  );
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
