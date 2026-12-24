#!/usr/bin/env node
// bing MCP server (P8): Bing Webmaster search stats, page stats, and URL info. Read-only.
import { createRequire } from "node:module";
import { capabilitiesPayload, gatedWrite, healthPayload, loadProjectEnv, serveMcp, z, type StubServerConfig } from "@karailker/awesome-seo-core";
import { BING_KEY_VAR, inboundLinks, pageStats, searchStats, submitUrl, urlInfo } from "./tools.js";

// Credentials come from the project's .env (AWESOME_SEO_ENV_FILE, set by the plugin). Only warnings are printed.
for (const w of loadProjectEnv(process.env.AWESOME_SEO_ENV_FILE).warnings) console.error(`awesome-seo: ${w}`);

const { version } = createRequire(import.meta.url)("../package.json") as { version: string };

const CONFIG: StubServerConfig = {
  prefix: "bing",
  name: "bing",
  version,
  credentialVars: [BING_KEY_VAR],
  tools: [
    { name: "bing_health", access: "read", credentials: [] },
    { name: "bing_capabilities", access: "read", credentials: [] },
    { name: "bing_search_stats", access: "read", credentials: [BING_KEY_VAR] },
    { name: "bing_page_stats", access: "read", credentials: [BING_KEY_VAR] },
    { name: "bing_url_info", access: "read", credentials: [BING_KEY_VAR] },
    { name: "bing_inbound_links", access: "read", credentials: [BING_KEY_VAR] },
    { name: "bing_submit_url", access: "write", credentials: [BING_KEY_VAR] },
  ],
};

const asText = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }] });
const site = z.string().min(1).describe("Site URL as registered in Bing, e.g. https://example.com/");

serveMcp(CONFIG.name, CONFIG.version, (server) => {
  server.registerTool(
    "bing_health",
    { description: "Process status and configuration presence. Never returns secret values.", inputSchema: {} },
    async () => asText(healthPayload(CONFIG)),
  );
  server.registerTool(
    "bing_capabilities",
    { description: "List of tools, whether each is read or write, and credentials each requires.", inputSchema: {} },
    async () => asText(capabilitiesPayload(CONFIG)),
  );
  server.registerTool(
    "bing_search_stats",
    {
      description: "Daily impressions and clicks for the site (Bing rank and traffic), optionally limited to a date range and written as JSONL.",
      inputSchema: {
        site,
        start_date: z.string().optional().describe("YYYY-MM-DD"),
        end_date: z.string().optional().describe("YYYY-MM-DD"),
        output_path: z.string().optional().describe("Relative to the data directory, ends in .jsonl"),
      },
    },
    async (args) => asText(await searchStats(args)),
  );
  server.registerTool(
    "bing_page_stats",
    {
      description: "Per-page, per-day impressions, clicks, and positions for the site, optionally written as JSONL.",
      inputSchema: { site, output_path: z.string().optional().describe("Relative to the data directory, ends in .jsonl") },
    },
    async (args) => asText(await pageStats(args)),
  );
  server.registerTool(
    "bing_url_info",
    { description: "Crawl and index information for one URL: HTTP status, last crawl, discovery date.", inputSchema: { site, url: z.string().url() } },
    async (args) => asText(await urlInfo(args)),
  );
  server.registerTool(
    "bing_inbound_links",
    {
      description: "Inbound links Bing knows for the site: linked pages with their counts, and the linking pages and anchor texts of the most linked ones.",
      inputSchema: {
        site,
        output_path: z.string().optional().describe("Relative to the data directory, ends in .jsonl"),
        max_targets: z.number().int().min(0).max(50).optional().describe("Linked pages to read the sources of (default 10)"),
      },
    },
    async (args) => asText(await inboundLinks(args)),
  );
  server.registerTool(
    "bing_submit_url",
    {
      description: "WRITE: submit a URL to Bing for crawling. Requires an approved proposal for this exact site and URL (approval gate). Daily quota.",
      inputSchema: { site, url: z.string().url() },
    },
    async (args) => asText(await gatedWrite({ actionType: "bing_submit_url", target: args.site, payload: args }, () => submitUrl(args))),
  );
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
