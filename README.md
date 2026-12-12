# Awesome SEO / GEO / AIO / AEO

[![CI](https://github.com/karailker/awesome-seo-geo-aio-aeo/actions/workflows/ci.yml/badge.svg)](https://github.com/karailker/awesome-seo-geo-aio-aeo/actions/workflows/ci.yml)

A Claude Code plugin that audits one website across SEO (Search Engine Optimization), GEO (Generative Engine Optimization), AIO (AI Optimization, AI discoverability), and AEO (Answer Engine Optimization). It combines sitemap discovery, a local crawl, Google Search Console, GA4, Bing Webmaster, Yandex Metrica and Webmaster, PageSpeed Insights, and CrUX. Reports are in English, and every finding cites the observations behind it.

Local-first: data stays in a SQLite file in your project folder. Write actions to search engines (sitemap submit, URL submit) need an approved proposal, and a hook blocks them until one exists.

**Status (2026-12-08):** plugin 0.2.14, core 0.2.15. A full test of every command, agent and tool on one live store ran on 2026-12-08 (`docs/research/2026-12-08-full-test-matrix.md`). See `STATUS.md` for live checks, known gaps, and open decisions.

**Terms:** SEO = Search Engine Optimization. GEO = Generative Engine Optimization. AIO = AI Optimization (AI discoverability). AEO = Answer Engine Optimization. GSC = Google Search Console. GA4 = Google Analytics 4. PSI = PageSpeed Insights. CrUX = Chrome User Experience Report. MCP = Model Context Protocol.

## Install as a Claude Code plugin

Prerequisites:
- Claude Code 2.1 or newer
- Node.js 22.18 or newer (`npx` is used to start the MCP servers and the CLI)
- [uv](https://docs.astral.sh/uv/) (starts the Python crawler)
- Google Chrome, only for the local Lighthouse fallback (set `CHROME_PATH` if it is not found automatically)

Add the marketplace and install the plugin:

```
/plugin marketplace add karailker/awesome-seo-geo-aio-aeo
/plugin install awesome-seo --marketplace karailker/awesome-seo-geo-aio-aeo
```

Or from a terminal:

```bash
claude plugin marketplace add karailker/awesome-seo-geo-aio-aeo
claude plugin install awesome-seo@awesome-seo-marketplace
```

Check it with `claude plugin list`. The first run downloads the npm packages through `npx`.

**Load from a local checkout (development):**

```bash
git clone https://github.com/karailker/awesome-seo-geo-aio-aeo.git
claude --plugin-dir /path/to/awesome-seo-geo-aio-aeo
```

## Set up a project

Run these from your project folder (the database and data directory are created there). Set the environment first (see Credentials).

```bash
npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo migrate
npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo seed --origin https://www.example.com --sitemap https://www.example.com/sitemap.xml
```

Use the origin your sitemap and search consoles use (for example `www`). Hosts are not merged.

Then, in Claude Code, one command is enough: `/site-check` (quick sample) or `/site-audit` (full, deep). They use every connected source and skip the ones without credentials, reporting them as missing. The single-purpose commands remain: `/sitemap-sync`, `/crawl-run`, `/seo-audit <origin> <start> <end>`, `/geo-audit`, `/aio-audit`, `/aeo-audit`, `/perf-audit`, `/approve-action`.

## Commands

| Command | What it does |
|---|---|
| `/sitemap-sync` | Discovers sitemap URLs and stores them |
| `/site-check` | Quick check of the whole site: connections, a 50-URL sample crawl, search, traffic, performance, one combined report. No tool choice needed |
| `/site-audit` | Full deep audit: every connected source, full crawl, rendering of script-built pages, Search Console URLs, change since the last run, performance sample, evidence-auditor check |
| `/sitemap-generate` | Writes an XML sitemap from the indexable crawled pages |
| `/schema-generate` | JSON-LD for one page, from the facts on that page |
| `/page-audit` | One page: on-page signals, structured data, PageSpeed |
| `/seo-setup`, `/seo-doctor` | First-time setup; readiness check |
| `/crawl-run` | Crawls discovered URLs (robots.txt on every hop, 1 request per second per host) and stores the results |
| `/seo-audit` | Search Console, GA4, Bing, Yandex, and sitemap reconciliation, with traffic and AI referral sections |
| `/geo-audit`, `/aio-audit`, `/aeo-audit` | GEO, AIO, and AEO checks: citation readiness, AI crawler access, llms.txt, structured data validation |
| `/perf-audit` | PageSpeed Insights lab values and CrUX field values, reported separately; local Lighthouse fallback |
| `/approve-action` | Reviews write proposals, runs approved ones, verifies and records them |

MCP tools (`google_*`, `yandex_*`, `bing_*`, `performance_*`, `crawl_*`) are listed in `docs/MCP.md`.

## Credentials

Keys and tokens never go into the repo, the database, or logs. Put each secret in a file outside the repo with mode 600 and load it before starting Claude Code (for example `set -a; . ~/.config/awesome-seo/bing.env; set +a`). Variable names are listed in `.env.example`.

| Source | Variables | How to get it |
|---|---|---|
| Search Console, GA4 | `GOOGLE_SERVICE_ACCOUNT_KEY_FILE` (path to the key file) | Create a service account, enable the Search Console and GA4 Data APIs, download its JSON key, and add the service account email to the property (Search Console: Users and permissions; GA4: Property access). An OAuth client JSON does not work for this. |
| Yandex Metrica, Yandex Webmaster | `YANDEX_METRICA_TOKEN`, `YANDEX_WEBMASTER_TOKEN`, `YANDEX_METRICA_COUNTER_ID` | OAuth token from a Yandex app with the Metrica and Webmaster permissions |
| Bing Webmaster | `BING_WEBMASTER_API_KEY` | API key from Bing Webmaster Tools |
| PageSpeed Insights, CrUX | `PAGESPEED_API_KEY`, `CRUX_API_KEY` | API keys. Enable both APIs in the key's Google Cloud project and allow them in the key's restrictions. |
| Crawler identity | `AWESOME_SEO_CONTACT_URL` | A page that describes your crawler; it goes into the User-Agent |
| Storage | `AWESOME_SEO_DB` (default `data/awesome-seo.sqlite`), `AWESOME_SEO_DATA_DIR` (default `data/`) | Optional overrides |

## Command line

The CLI is published as `@karailker/awesome-seo-core` and runs with `npx`:

| Command | Purpose |
|---|---|
| `migrate`, `seed` | Database schema and the single site |
| `sitemap-ingest`, `crawl-ingest` | Store sitemap and crawl JSONL |
| `seo-audit`, `geo-audit` | Markdown reports (inputs: `--gsc`, `--ga4`, `--metrica`, `--bing`, `--yandex`, `--access`) |
| `technical-audit` | Markdown technical report for one or more crawl runs (`--origin`, optional repeated `--run`, optional `--gsc`) |
| `gsc-urls` | Search Console pages no crawl run fetched, written as crawl input |
| `sitemap-generate` | XML sitemap of the indexable pages of a crawl run (local file) |
| `link-urls` | Internal link targets not yet crawled, written as crawl input |
| `render-urls`, `crawl-merge` | Pages with no static text, and folding a rendered crawl of them into a run |
| `diff` | Change report between two crawl runs or two sitemap snapshots |
| `audit` | One report for the whole site (`--mode quick\|deep`): ranked Needs attention list, one Missing data list, technical, GEO and SEO reports |
| `config` | Validate the project settings file `awesome-seo.json` (source identifiers, no secrets) or write a template |
| `approval list\|propose\|approve\|reject\|record` | Write approval flow |

## Development

```bash
git clone https://github.com/karailker/awesome-seo-geo-aio-aeo.git && cd awesome-seo-geo-aio-aeo
corepack pnpm install
corepack pnpm -r build        # TypeScript: core, MCP servers
corepack pnpm -r test         # Vitest
cd mcp-servers/crawl && uv sync && uv run pytest
```

One command checks everything: `corepack pnpm verify` (build, typecheck, all tests including the plugin structure checks, and the crawler tests). `corepack pnpm evaluate` prints precision and recall of the report rules on the golden dataset (`docs/EVALUATION.md`). Before a release run `corepack pnpm release:check`: it checks versions, npm state, packed dependencies, the tag and the git state, and prints the publish commands without an OTP.

Repo scripts: `pnpm db:migrate`, `pnpm db:seed`, `pnpm sitemap:ingest`, `pnpm crawl:ingest`, `pnpm seo:audit`, `pnpm geo:audit`, `pnpm approval` (they run `packages/core/dist/cli.js`).

Layout:
- `packages/core`: shared TypeScript: SQLite store (the only writer), migrations, ingest, reports, approval engine, and the `awesome-seo` CLI.
- `mcp-servers/google`, `yandex`, `bing`, `performance`: TypeScript MCP servers (npm packages `@karailker/awesome-seo-mcp-*`).
- `mcp-servers/crawl`: Python crawler (FastMCP), run with `uv`.
- `.claude-plugin/`: plugin and marketplace manifests. The plugin's MCP servers are declared in `plugin.json`. There is no root `.mcp.json`; a project-scope copy of the write servers would bypass the approval hook.
- `commands/`, `agents/`, `skills/`, `hooks/`: plugin content (the PreToolUse approval gate is in `hooks/`).
- `knowledge/`: reference lists (AI referrer hosts).
- `docs/`: architecture, data model, MCP tools, agents and skills, security and approval, roadmap.

## Publishing

The packages are published under `@karailker`; `corepack pnpm release:check` lists the version of each and whether it is on npm. Publish with a fresh OTP from the package directory, one package at a time:

```bash
cd packages/core && corepack pnpm publish --access public --no-git-checks --otp=<code>
```

Plugin updates reach users through the marketplace: `claude plugin marketplace update awesome-seo-marketplace`, then reinstall the plugin and restart Claude Code. Do not paste OTP codes into chat or commit them.

## Security

- Write tools (`google_gsc_submit_sitemap`, `yandex_webmaster_add_sitemap`, `bing_submit_url`) run only after the PreToolUse hook finds an approved proposal for the exact payload. The hook fails closed: a check that cannot run blocks the call.
- Analytics are aggregates only. Individual-user and session dimensions are refused.
- The crawler follows robots.txt, rate-limits per host, and identifies itself.
- Tests make no external calls.

## Documentation

- `docs/ARCHITECTURE.md`: design and decisions
- `docs/ROADMAP.md`: phases and done criteria
- `docs/MCP.md`: tool reference
- `docs/DATA-MODEL.md`: SQLite tables
- `docs/AGENTS-AND-SKILLS.md`: agents, skills, commands, status
- `docs/SECURITY-AND-APPROVAL.md`: credentials, approval flow, hook, crawler policy
- `STATUS.md`: current state, known gaps
- `CHANGELOG.md`: release history
- `CONTRIBUTING.md`: setup, verification, adding golden evaluation cases
- `SECURITY.md`: vulnerability reporting and write-tool policy
- [Report a bug or false positive](https://github.com/karailker/awesome-seo-geo-aio-aeo/issues/new/choose)

## License

MIT. See `LICENSE`.
