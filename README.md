# Awesome SEO / GEO / AIO / AEO

[![CI](https://github.com/karailker/awesome-seo-geo-aio-aeo/actions/workflows/ci.yml/badge.svg)](https://github.com/karailker/awesome-seo-geo-aio-aeo/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@karailker/awesome-seo-core?label=core)](https://www.npmjs.com/package/@karailker/awesome-seo-core)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

A Claude Code plugin that audits a website and shows the evidence for every finding. It crawls your site on your own machine, adds Search Console, analytics and performance data if you connect them, and writes a report with a prioritized action plan.

It covers classic search (SEO) and the ways AI systems find and quote a page: generative engine optimization (GEO), AI discoverability (AIO) and answer readiness (AEO).

- Every finding points to a stored crawl row or API result.
- A source you did not connect is listed as missing. No numbers are filled in for it.
- Nothing is changed on your site, and nothing is sent to a search engine without your approval.

[Install](#install) · [First audit](#your-first-audit) · [Connect accounts](#connect-your-accounts) · [Commands](#commands) · [Workflows](#common-workflows) · [Settings](#settings) · [Troubleshooting](#troubleshooting)

## What a report looks like

This is part of the report for the demo site in this repository ([full sample](examples/reports/quick.md)):

```text
## Technical score
- 75 of 100 for the sampled pages. Project-defined (docs/SCORING.md), from crawl checks only; not a ranking factor.

## Needs attention
- [high] 1 page(s) are set to noindex and listed in the sitemap (technical; measured)
- [medium] AI crawler GPTBot is blocked on 1 of 1 sampled URLs (geo; confidence high, measured; 1 observation(s) as evidence)
- [low] 8 page(s) under 300 words (geo; confidence low, inferred; 8 observation(s) as evidence)

## Missing data
- (technical) No page was rendered in a browser, so content added only by scripts is not checked.
- (technical) 1 URL(s) were robots-blocked and not fetched. They are not counted as missing.
```

The same report also has a numbered action plan. Each item says what to fix and how to verify the fix.

## What it checks

| Area | What you get | Needs |
|---|---|---|
| Crawl and technical | Status codes, redirects, canonicals, titles and descriptions, headings, indexability, broken internal links, images, sitemap problems, page templates, hreflang | Nothing |
| AI visibility | robots.txt rules for AI crawlers, `llms.txt`, JSON-LD syntax and recommended properties, FAQ markup, Organization and author signals | Nothing |
| Search performance | Queries and pages, clicks and impressions, click gaps, sitemap against indexed pages | Search Console, Bing Webmaster or Yandex Webmaster |
| Traffic | Sessions by source, including visits referred by AI assistants | GA4 or Yandex Metrica |
| Performance | Lab metrics (Lighthouse) and field metrics (real users, CrUX), kept in separate tables | PageSpeed and CrUX keys, or Chrome for local Lighthouse |
| Merchant feed | Product issues grouped by type | Merchant Center |

```mermaid
flowchart LR
  A[Your website] -->|polite crawl| B[(Local database)]
  C[Search Console, GA4, Bing,<br>Yandex, CrUX, Merchant] -->|your own keys| B
  B --> D[Report with evidence<br>and action plan]
```

## Requirements

| Tool | Version | Used for |
|---|---|---|
| [Claude Code](https://code.claude.com/docs/en/setup) | 2.1.295 or newer | Runs the plugin |
| [Node.js](https://nodejs.org/en/download) | Node.js 22.18 or newer | The database, the reports and four of the MCP servers |
| [uv](https://docs.astral.sh/uv/getting-started/installation/) | recent | The crawler (Python) |
| Chrome or Chromium | optional | Pages built by JavaScript, and local Lighthouse |

No API key or settings file is needed to start.

## Install

### 1. Make a folder for the site

Reports, the database and your keys live in the folder where you start Claude Code. Use one folder per project.

```bash
mkdir my-site-audit
cd my-site-audit
printf 'data/\n.env\n' >> .gitignore   # keeps results and keys out of git
claude
```

### 2. Add the plugin

Inside Claude Code, type these one at a time:

```text
/plugin marketplace add karailker/awesome-seo-geo-aio-aeo
/plugin install awesome-seo@awesome-seo-marketplace
/reload-plugins
```

You can do the same from a terminal:

```bash
claude plugin marketplace add karailker/awesome-seo-geo-aio-aeo
claude plugin install awesome-seo@awesome-seo-marketplace --scope user
```

`--scope user` makes the plugin available in every folder. `--scope local` limits it to the current one.

The first start takes longer than usual, because `npx` and `uv` download what the five servers need.

### 3. Check the machine

```text
/seo-doctor
```

It reports whether Node.js, uv, Chrome and the data folder are ready, and prints the install command for anything missing.

## Your first audit

```text
/site-check https://www.your-site.com
```

`/site-check` takes a few minutes and needs no setup. It:

1. finds pages through the sitemap, or through links on the home page if there is no sitemap,
2. crawls a sample of up to 50 pages, at one request per second, following robots.txt,
3. reads whatever accounts you have connected,
4. writes `data/reports/site-check-<host>-<date>.md` and shows the score, the action plan and the missing data.

A site with no sitemap and no links on its home page has nothing to audit (`example.com` is one).

When you want the whole site, run:

```text
/site-audit https://www.your-site.com
```

It crawls up to 500 pages by default, renders pages built by scripts, compares with your last run, samples performance, has a second agent check the report against the evidence, and writes CSV files of things to fix. Expect 30 minutes or more. Read-only, like every audit.

## Connect your accounts

Each account adds a part of the report. Connect only the ones you have.

Run the setup in your own terminal, in the project folder. Do not run it inside the Claude Code chat: keys are typed at a hidden prompt, so they never appear in a conversation.

```bash
npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo auth setup
```

It walks through each service, checks every key against the service before saving it, and writes `.env` (readable only by you). Then restart Claude Code, or run `/reload-plugins`.

| Service | What you need | Name for `auth login` |
|---|---|---|
| Search Console, GA4, Merchant Center | A Google service account, or your own Google sign-in. With the [gcloud CLI](https://cloud.google.com/sdk/docs/install) installed, the setup creates the account for you | `google` |
| Bing Webmaster | API key from Bing Webmaster Tools, Settings, API Access | `bing` |
| Yandex Webmaster and Metrica | Yandex OAuth token | `yandex` |
| PageSpeed Insights | Google API key | `pagespeed` |
| Chrome UX Report | Google API key (the PageSpeed one can be shared) | `crux` |

One step stays manual for a Google service account: add its email address as a user in Search Console, GA4 and Merchant Center. [`docs/CREDENTIALS.md`](docs/CREDENTIALS.md) has the full instructions for each service.

Other useful commands:

```bash
npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo auth status           # what is set, and whether the service accepts it
npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo auth login <service>  # add one, or renew an expired one
npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo auth logout <service> # remove one
```

### Tell the audit which property to read

A key is not enough for GA4, Yandex and Merchant Center. The audit also needs their IDs, in `awesome-seo.json` in the project folder. Create the file with:

```text
/seo-setup https://www.your-site.com
```

Then add the blocks you need:

```json
{
  "origin": "https://www.your-site.com",
  "gsc": { "property": "sc-domain:your-site.com" },
  "ga4": { "propertyId": "123456789" },
  "yandex": { "hostId": "https:www.your-site.com:443", "counterId": "12345678" },
  "merchant": { "accountId": "123456789" }
}
```

These are identifiers, not secrets. If your Search Console property is a URL prefix, use that exact URL, for example `https://www.your-site.com/`.

`/connections-check` shows which servers run and which keys they can see, without printing any value.

## Commands

Type a command in Claude Code. `<...>` is required, `[...]` is optional. Where `[origin]` is left out, the one in `awesome-seo.json` is used.

| Command | What it does |
|---|---|
| `/site-check [origin]` | Quick check of the whole site on a sample |
| `/site-audit [origin]` | Full audit of the whole site, with fix files |
| `/page-audit <url>` | One page: on-page signals, structured data, indexability, PageSpeed |
| `/perf-audit [url ...]` | Lab and field performance for a few pages |
| `/seo-audit <origin> <start> <end>` | Search Console and sitemap findings for a period (dates as YYYY-MM-DD) |
| `/technical-audit <origin>` | Technical findings from the latest crawl |
| `/geo-audit [origin]`, `/aio-audit [origin]`, `/aeo-audit [origin]` | AI visibility and answer readiness from the latest crawl |
| `/hreflang-audit [origin]` | Language and region tags from the latest crawl |
| `/ecommerce-audit [account-id]` | Merchant Center feed problems |
| `/sitemap-sync [sitemap-url]`, `/crawl-run [url-cap]` | Read the sitemap, then crawl, when you want the steps one by one |
| `/sitemap-generate <origin>` | Write a sitemap file from indexable pages (nothing is uploaded) |
| `/schema-generate <url> [type]` | Write JSON-LD for a page from facts on that page |
| `/seo-monitor [origin]` | Report what got worse since the last check |
| `/verify-external <audit-data.json>` | Check a claude-seo audit against your own crawl |
| `/seo-setup <origin>`, `/seo-doctor`, `/connections-check` | Set up and troubleshoot |
| `/approve-action` | Review and approve a change before it is sent |

You can also ask in plain words ("which pages lost impressions?"). Claude picks from the plugin's 20 skills and 5 agents.

## Common workflows

### Fix what the audit found

Run `/site-audit`. Start with the action plan, top to bottom. `data/fixes/<host>-<date>/` holds CSV files for titles and descriptions, redirects for missing pages, sitemap problems and broken links. The proposed values are left empty on purpose: you fill them in. Run the audit again to see what changed.

### Watch for regressions

Run `/seo-monitor` once a week. The first run records a baseline. Later runs write an alert file under `data/alerts/<host>/` for a new `noindex`, changed status codes or canonicals, URLs dropped from the sitemap, lost impressions, or worse field metrics. The plugin installs no schedule; [`docs/MONITORING.md`](docs/MONITORING.md) shows how to set one up.

### Get a second opinion on claude-seo

If you already ran claude-seo, `/verify-external <audit-data.json>` checks what its findings claim against this plugin's own crawl and marks each one confirmed, contradicted or not checkable ([`docs/VERIFY-EXTERNAL.md`](docs/VERIFY-EXTERNAL.md)).

### Submit a sitemap or a URL

Three actions can write to a search engine: submitting a sitemap to Search Console, adding one in Yandex Webmaster, and submitting a URL to Bing. Ask Claude to prepare a proposal, which records exactly what would be sent. Nothing happens until you approve it with `/approve-action`. A hook blocks the call if the proposal is missing, changed, expired or not approved.

## Reading the report

- The technical score is defined by this project ([`docs/SCORING.md`](docs/SCORING.md)). It is not a Google, Bing, Yandex or AI platform ranking factor.
- Severities (high, medium, low, info) are also project-defined.
- "Measured" means counted from your data. "Inferred" means a judgement built on it, with a stated confidence.
- Read "Missing data" before acting. It tells you what the report could not see.
- Lab numbers come from a test run and vary between runs. Field numbers come from real users. They are never mixed.

## Files in your project

| Path | Contents |
|---|---|
| `awesome-seo.json` | Site address and property IDs (no secrets) |
| `.env` | API keys, written by `auth login` |
| `data/awesome-seo.sqlite` | Crawl results, observations, findings, proposals |
| `data/reports/` | Reports and action plans, Markdown and JSON |
| `data/fixes/` | CSV files of things to fix |
| `data/alerts/` | Monitoring baseline and alerts |

The command-line tool can also render a report as one printable HTML page (`awesome-seo audit --format html`, see [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md)).

## Settings

Everything in `awesome-seo.json` except `origin` is optional.

| Key | Default | Meaning |
|---|---|---|
| `origin` | required | The site, for example `https://www.your-site.com` |
| `sitemap` | `<origin>/sitemap.xml` | Sitemap address |
| `urlCap` | 500 | Most pages to crawl (up to 10000) |
| `thinContentWords` | 100 | Fewer main-content words than this counts as thin in template groups |
| `brandTerms` | none | Your brand names, to separate branded queries |
| `gsc.property` | `sc-domain:<host without www>` | Search Console property |
| `ga4.propertyId` | off | GA4 property |
| `bing.site` | `<origin>/` | Site as registered in Bing |
| `yandex.hostId`, `yandex.counterId` | off | Yandex Webmaster host and Metrica counter |
| `merchant.accountId` | off | Merchant Center account |
| `performance.urls` | none | Pages whose field data `/seo-monitor` follows (up to 10) |
| `monitor.*` | see [`docs/MONITORING.md`](docs/MONITORING.md) | Alert thresholds |

For several sites in one project, use `{ "sites": [ { "origin": "..." }, { "origin": "..." } ] }`. Each run works on one of them.

## Privacy and security

- The database and reports stay on your computer. The plugin has no telemetry.
- Requests go to the site you audit and, only when you connect them, to Google, Bing and Yandex with your own keys. Common Crawl is queried only if you ask. Packages are downloaded from npm and PyPI.
- Claude reads the results to write its answers, so they become part of your Claude conversation.
- The crawler identifies itself, follows robots.txt and keeps to one request per second per host. Only crawl sites you own or are allowed to test.
- Analytics are read as totals, not per visitor.

Details: [`docs/SECURITY-AND-APPROVAL.md`](docs/SECURITY-AND-APPROVAL.md). To report a problem: [`SECURITY.md`](SECURITY.md).

## Limits

- One site per run. Pages behind a login are not crawled.
- The audit does not ask AI assistants questions about your site; it checks whether they can read and quote it.
- Readability is judged for Turkish and English only.
- Search Console data arrives a few days late, and is sampled for large sites.

## Troubleshooting

| Problem | What to do |
|---|---|
| The commands do not appear | Run `/reload-plugins`, or restart Claude Code |
| A server does not start, often on a slow disk such as WSL `/mnt` | Start with `MCP_TIMEOUT=30000 claude` |
| Something is not installed | `/seo-doctor` |
| `AUTH_MISSING` or `PERMISSION_DENIED` | `/connections-check`, then `auth login <service>`. For Google, check that the service account is a user of the property |
| `auth login` refuses to run | It needs a real terminal, and `.env` must be in `.gitignore` if the folder is a git repository |
| Google sign-in stops after 7 days | Your OAuth consent screen is in "Testing". Publish the app, or sign in again |
| Pages show no text | They are built by scripts. Install Chrome and run `/site-audit` |
| The site limited the crawl | Wait and run again. The report lists the pages that were not checked |

Still stuck? [Open an issue](https://github.com/karailker/awesome-seo-geo-aio-aeo/issues).

## Update and uninstall

```bash
claude plugin update awesome-seo@awesome-seo-marketplace --scope user
```

Use the scope you installed with, then restart Claude Code.

To remove it:

1. In your own terminal, in your project folder, remove the keys you added: `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo auth logout <service>` (`auth status` lists them).
2. In Claude Code, run `/plugin uninstall awesome-seo@awesome-seo-marketplace`, then `/plugin marketplace remove awesome-seo-marketplace`.
3. Delete `data/`, `awesome-seo.json` and `.env` if you no longer need them.

## Using the MCP servers without the plugin

The four Node.js servers are on npm and in the [MCP Registry](https://registry.modelcontextprotocol.io) as `io.github.karailker/awesome-seo-google`, `-bing`, `-yandex` and `-performance`. Each has its own README with its tools and variables: [google](mcp-servers/google/README.md), [bing](mcp-servers/bing/README.md), [yandex](mcp-servers/yandex/README.md), [performance](mcp-servers/performance/README.md). The commands, reports and crawler come with the plugin.

[![Bing Webmaster Tools MCP server](https://mcprush.com/badge/bing-webmaster-tools-mcp/card.svg)](https://mcprush.com/to/bing-webmaster-tools-mcp?ref=badge)
[![Google Search Console, GA4 and Merchant Center MCP server](https://mcprush.com/badge/google-search-console-ga4-and-merchant-center-mcp/card.svg)](https://mcprush.com/to/google-search-console-ga4-and-merchant-center-mcp?ref=badge)
[![PageSpeed Insights, CrUX and Lighthouse MCP server](https://mcprush.com/badge/pagespeed-insights-crux-and-lighthouse-mcp/card.svg)](https://mcprush.com/to/pagespeed-insights-crux-and-lighthouse-mcp?ref=badge)
[![Yandex Metrica and Webmaster MCP server](https://mcprush.com/badge/yandex-metrica-and-webmaster-mcp/card.svg)](https://mcprush.com/to/yandex-metrica-and-webmaster-mcp?ref=badge)

## How well does it work?

[`docs/BENCHMARK.md`](docs/BENCHMARK.md) records the method and results on the demo site and on public pages of three sites, next to claude-seo, including the gaps it found. In a clone, `corepack pnpm benchmark` measures precision and recall locally.

## Contributing

Bug reports and false-positive reports are welcome: every false positive becomes a test case before it is fixed. See [`CONTRIBUTING.md`](CONTRIBUTING.md), and [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md) for the build, the CLI and the repository layout.

## License

[MIT](LICENSE)
