#!/usr/bin/env node
// performance MCP server (P5): PageSpeed Insights, CrUX, and a local Lighthouse run used as fallback.
import { createRequire } from "node:module";
import { capabilitiesPayload, healthPayload, loadProjectEnv, serveMcp, z, type StubServerConfig } from "@karailker/awesome-seo-core";
import { CRUX_KEY_VAR, cruxHistory, cruxQuery, lighthouseLocalRun, PSI_KEY_VAR, psiRun, saveResult } from "./tools.js";

// Credentials come from the project's .env (AWESOME_SEO_ENV_FILE, set by the plugin). Only warnings are printed.
for (const w of loadProjectEnv(process.env.AWESOME_SEO_ENV_FILE).warnings) console.error(`awesome-seo: ${w}`);

const { version } = createRequire(import.meta.url)("../package.json") as { version: string };

const CONFIG: StubServerConfig = {
  prefix: "performance",
  name: "performance",
  version,
  credentialVars: [PSI_KEY_VAR, CRUX_KEY_VAR],
  tools: [
    { name: "performance_health", access: "read", credentials: [] },
    { name: "performance_capabilities", access: "read", credentials: [] },
    { name: "performance_psi_run", access: "read", credentials: [PSI_KEY_VAR] },
    { name: "performance_crux_query", access: "read", credentials: [CRUX_KEY_VAR] },
    { name: "performance_crux_history", access: "read", credentials: [CRUX_KEY_VAR] },
    { name: "performance_lighthouse_local_run", access: "read", credentials: [] },
  ],
};

const asText = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }] });
const output_path = z.string().optional().describe("Also save the result to this .json file under data/, e.g. performance/home.json");

serveMcp(CONFIG.name, CONFIG.version, (server) => {
  server.registerTool(
    "performance_health",
    { description: "Process status and configuration presence. Never returns secret values.", inputSchema: {} },
    async () => asText(healthPayload(CONFIG)),
  );
  server.registerTool(
    "performance_capabilities",
    { description: "List of tools, whether each is read or write, and credentials each requires.", inputSchema: {} },
    async () => asText(capabilitiesPayload(CONFIG)),
  );
  server.registerTool(
    "performance_psi_run",
    {
      description:
        "PageSpeed Insights for one URL. Returns lab_* (Lighthouse run) and field_* (CrUX p75) values in separate fields, plus opportunities.",
      inputSchema: {
        url: z.string().url(),
        strategy: z.enum(["mobile", "desktop"]).default("mobile"),
        fallback_local: z.boolean().default(true).describe("Run local Lighthouse when PSI fails"),
        output_path,
      },
    },
    async ({ output_path: file, ...args }) => asText(await saveResult(await psiRun(args), file)),
  );
  server.registerTool(
    "performance_lighthouse_local_run",
    {
      description: "Local Lighthouse run on this machine (system Chrome; CHROME_PATH optional). Lab values only, tagged lighthouse-local.",
      inputSchema: {
        url: z.string().url(),
        strategy: z.enum(["mobile", "desktop"]).default("mobile"),
        output_path,
      },
    },
    async ({ output_path: file, ...args }) => asText(await saveResult(await lighthouseLocalRun(args), file)),
  );
  server.registerTool(
    "performance_crux_query",
    {
      description: "CrUX field data (p75) for an origin or a URL. Returns field_* values only.",
      inputSchema: {
        origin: z.string().url().optional(),
        url: z.string().url().optional(),
        form_factor: z.enum(["PHONE", "DESKTOP", "TABLET"]).optional(),
        output_path,
      },
    },
    async ({ output_path: file, ...args }) => asText(await saveResult(await cruxQuery(args), file)),
  );
  server.registerTool(
    "performance_crux_history",
    {
      description: "CrUX History: weekly p75 field_* series (up to 40 periods of 28 days) for an origin or URL, including LCP image subparts.",
      inputSchema: {
        origin: z.string().url().optional(),
        url: z.string().url().optional(),
        form_factor: z.enum(["PHONE", "DESKTOP", "TABLET"]).optional(),
        periods: z.number().int().min(1).max(40).default(25),
      },
    },
    async (args) => asText(await cruxHistory(args)),
  );
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
