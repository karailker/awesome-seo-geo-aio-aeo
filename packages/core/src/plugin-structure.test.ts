// Structural checks for the plugin content: skills, commands, agents, manifests and the hook. They run without
// the network and fail when a document refers to a tool, CLI command or file that does not exist.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(__dirname, "../../..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

function files(dir: string, name?: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...files(rel, name));
    else if (name ? entry.name === name : entry.name.endsWith(".md")) out.push(rel);
  }
  return out.sort();
}

const SKILLS = files("skills", "SKILL.md");
const COMMANDS = files("commands");
const AGENTS = files("agents");
const ALL = [...SKILLS, ...COMMANDS, ...AGENTS];

const frontmatter = (text: string) => text.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? null;

// Tool names the servers define: TypeScript servers list them in CONFIG, the crawler in TOOLS.
function definedTools(): Set<string> {
  const names = new Set<string>();
  for (const server of ["google", "yandex", "bing", "performance"]) {
    for (const m of read(`mcp-servers/${server}/src/index.ts`).matchAll(/\{ name: "([a-z0-9_]+)", access:/g)) names.add(m[1] as string);
  }
  for (const m of read("mcp-servers/crawl/src/crawl_server/server.py").matchAll(/\{"name": "([a-z0-9_]+)", "access"/g)) names.add(m[1] as string);
  return names;
}

const cliCommands = (): Set<string> => new Set([...read("packages/core/src/cli.ts").matchAll(/case "([a-z-]+)":/g)].map((m) => m[1] as string));

describe("plugin content", () => {
  it("finds the skills, commands and agents it checks", () => {
    expect(SKILLS.length).toBeGreaterThanOrEqual(16);
    expect(COMMANDS.length).toBeGreaterThanOrEqual(13);
    expect(AGENTS.length).toBe(5);
  });

  it.each(ALL)("%s has frontmatter with a description", (file) => {
    const fm = frontmatter(read(file));
    expect(fm, "frontmatter").not.toBeNull();
    expect(fm).toMatch(/^description:\s*\S/m);
  });

  it.each(COMMANDS)("%s states the output language rule", (file) => {
    expect(read(file)).toContain("Language: write the report in English.");
  });

  // Without this a model writes a made-up time into file names.
  it.each(COMMANDS)("%s says where a timestamp comes from when it asks for one", (file) => {
    const text = read(file);
    if (/<UTC [^>]*>|\/(site-audit|site-check)-<host>/.test(text)) expect(text).toContain("date -u +%Y%m%dT%H%M%SZ");
  });

  it.each(SKILLS)("%s has a name that matches its folder", (file) => {
    const folder = file.split("/").slice(-2)[0];
    expect(frontmatter(read(file))).toMatch(new RegExp(`^name:\\s*${folder}\\s*$`, "m"));
  });

  it("refers only to CLI commands that exist", () => {
    const known = cliCommands();
    const bad: string[] = [];
    for (const file of ALL) {
      for (const m of read(file).matchAll(/core@0\.2 awesome-seo ([a-z][a-z-]*)/g)) {
        if (!known.has(m[1] as string)) bad.push(`${file}: ${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("refers only to MCP tools that a server defines", () => {
    const known = definedTools();
    const bad: string[] = [];
    for (const file of [...ALL, "README.md", "docs/MCP.md", "docs/AGENTS-AND-SKILLS.md"]) {
      for (const m of read(file).matchAll(/mcp__plugin_awesome-seo_[a-z0-9]+__([a-z0-9_]+)/g)) {
        if (!known.has(m[1] as string)) bad.push(`${file}: ${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("refers to plugin files through the plugin root, and only to ones that exist", () => {
    const bad: string[] = [];
    for (const file of ALL) {
      for (const m of read(file).matchAll(/`(\$\{CLAUDE_PLUGIN_ROOT\}\/)?((?:docs|hooks|packages|mcp-servers|knowledge|skills|commands|agents)\/[A-Za-z0-9_./-]+)`/g)) {
        const path = m[2] as string;
        // a bare path would be looked up in the user's project, where it does not exist
        if (!m[1]) bad.push(`${file}: ${path} lacks the plugin root`);
        else if (!existsSync(join(ROOT, path))) bad.push(`${file}: ${path}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe("plugin manifests and hook", () => {
  const plugin = JSON.parse(read(".claude-plugin/plugin.json"));
  const marketplace = JSON.parse(read(".claude-plugin/marketplace.json"));

  it("uses the same version in plugin.json and marketplace.json", () => {
    expect(marketplace.plugins[0].version).toBe(plugin.version);
  });

  it("declares the five servers, each reading the project .env", () => {
    expect(Object.keys(plugin.mcpServers).sort()).toEqual(["bing", "crawl", "google", "performance", "yandex"]);
    for (const name of ["google", "yandex", "bing", "performance"]) {
      expect(plugin.mcpServers[name].env.AWESOME_SEO_ENV_FILE).toBe("${CLAUDE_PROJECT_DIR}/.env");
    }
    expect(plugin.mcpServers.crawl.env.AWESOME_SEO_DATA_DIR).toBe("${CLAUDE_PROJECT_DIR}/data");
    expect(plugin.mcpServers.crawl.env.AWESOME_SEO_ENV_FILE).toBe("${CLAUDE_PROJECT_DIR}/.env");
  });

  // Claude Code loads skills one folder deep. Skills grouped by area are found only when plugin.json names the areas.
  it("registers the folder of every skill", () => {
    const listed = new Set((plugin.skills as string[] | undefined) ?? []);
    const areas = [...new Set(SKILLS.map((f) => `./${f.split("/").slice(0, 2).join("/")}/`))];
    expect(areas.filter((a) => !listed.has(a))).toEqual([]);
  });

  it("gives no skill the name of a command, which would hide one of them", () => {
    const commands = new Set(COMMANDS.map((f) => f.split("/").pop()?.replace(/\.md$/, "")));
    expect(SKILLS.map((f) => f.split("/").slice(-2)[0]).filter((s) => commands.has(s))).toEqual([]);
  });

  it("makes every server report its real version", () => {
    for (const server of ["google", "yandex", "bing", "performance"]) {
      expect(read(`mcp-servers/${server}/src/index.ts`)).toContain('createRequire(import.meta.url)("../package.json")');
    }
    expect(read("mcp-servers/crawl/src/crawl_server/__init__.py")).toContain(`__version__ = "${plugin.version}"`);
  });

  // release.yml publishes these to the MCP Registry, which rejects an entry that does not match its npm package.
  it("keeps every MCP Registry entry in step with its npm package", () => {
    for (const server of ["google", "yandex", "bing", "performance"]) {
      const pkg = JSON.parse(read(`mcp-servers/${server}/package.json`));
      const entry = JSON.parse(read(`mcp-servers/${server}/server.json`));
      expect(entry, server).toMatchObject({ name: pkg.mcpName, version: pkg.version, packages: [{ identifier: pkg.name, version: pkg.version }] });
      expect(entry.description.length, server).toBeLessThanOrEqual(100); // the registry's limit
    }
  });

  it("checks the approval inside every server that has a write tool", () => {
    for (const server of ["google", "yandex", "bing", "performance"]) {
      const source = read(`mcp-servers/${server}/src/index.ts`);
      const writes = source.match(/access: "write"/g)?.length ?? 0;
      expect(source.match(/await gatedWrite\(/g)?.length ?? 0, server).toBe(writes);
    }
  });

  it("gates every write tool and only write tools", () => {
    const hook = JSON.parse(read("hooks/hooks.json")).hooks.PreToolUse[0];
    const gated = new Set((hook.matcher as string).split("|").map((n) => n.replace(/^mcp__plugin_awesome-seo_[a-z]+__/, "")));
    const writes = new Set<string>();
    for (const server of ["google", "yandex", "bing", "performance"]) {
      for (const m of read(`mcp-servers/${server}/src/index.ts`).matchAll(/\{ name: "([a-z0-9_]+)", access: "write"/g)) writes.add(m[1] as string);
    }
    expect([...gated].sort()).toEqual([...writes].sort());
    // Exec form: no shell, so exit code 2 reaches Claude Code on every platform (PowerShell would lose it).
    expect(hook.hooks[0]).toMatchObject({ command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/hooks/scripts/validate-approval.mjs"], onFailure: "block" });
  });

  it("ships the hook script", () => {
    expect(existsSync(join(ROOT, "hooks/scripts/validate-approval.mjs"))).toBe(true);
  });
});

describe("documentation consistency", () => {
  const DOCS = ["README.md", "STATUS.md", "docs/ARCHITECTURE.md"];
  const knownCommands = new Set(COMMANDS.map((f) => f.split("/").pop()!.replace(/\.md$/, "")));
  const knownAgents = new Set(AGENTS.map((f) => f.split("/").pop()!.replace(/\.md$/, "")));
  const knownSkills = new Set(SKILLS.map((f) => f.split("/").slice(-3, -1).join("/")));
  const skillDomains = new Set(["seo", "geo", "aio", "aeo", "analytics", "performance", "ecommerce", "intelligence"]);

  it("does not reference nonexistent commands, agents, or skills in core docs", () => {
    const bad: string[] = [];
    for (const file of DOCS) {
      const text = read(file);
      for (const m of text.matchAll(/`\/([a-z]+-[a-z-]+)(?:\s[^`]*)?`/g)) {
        if (!knownCommands.has(m[1]!) && m[1] !== "reload-plugins") bad.push(`${file}: command /${m[1]}`); // Claude Code's own
      }
      for (const line of text.split("\n")) {
        if (/not built/i.test(line)) continue;
        for (const m of line.matchAll(/`([a-z]+-(?:analyst|auditor|orchestrator))`/g)) {
          if (!knownAgents.has(m[1]!)) bad.push(`${file}: agent ${m[1]}`);
        }
        for (const m of line.matchAll(/`([a-z]+\/[a-z-]+)`/g)) {
          const [domain] = m[1]!.split("/");
          if (skillDomains.has(domain!) && !knownSkills.has(m[1]!)) bad.push(`${file}: skill ${m[1]}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it("uses matching Node engine versions across package.json, README.md, and .nvmrc", () => {
    const rootEngine = JSON.parse(read("package.json")).engines?.node as string;
    const coreEngine = JSON.parse(read("packages/core/package.json")).engines?.node as string;
    const nvmrc = read(".nvmrc").trim();
    const minVersion = rootEngine.replace(/^>=/, "");
    expect(rootEngine).toBe(coreEngine);
    expect(nvmrc).toBe(minVersion);
    expect(read("README.md")).toContain(`Node.js ${minVersion}`);
  });

  it("enforces a CHANGELOG.md entry for the current plugin version", () => {
    const version = JSON.parse(read(".claude-plugin/plugin.json")).version as string;
    const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    expect(read("CHANGELOG.md")).toMatch(new RegExp(`^## \\[${escaped}\\]`, "m"));
    expect(read("scripts/release-check.mjs")).toContain("CHANGELOG.md");
  });
});

describe("several sites", () => {
  const SITE_COMMANDS = ["aeo-audit", "aio-audit", "crawl-run", "geo-audit", "hreflang-audit", "perf-audit", "seo-audit", "seo-monitor", "site-audit", "site-check", "sitemap-generate", "sitemap-sync", "technical-audit"];

  it("has every command that works on a site point to the one rule", () => {
    expect(read("docs/AGENTS-AND-SKILLS.md")).toContain("## Several sites");
    expect(SITE_COMMANDS.filter((name) => !read(`commands/${name}.md`).includes('"Several sites"'))).toEqual([]);
  });
});
