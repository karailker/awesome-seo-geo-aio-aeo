# Agents, skills, and commands

Status: as of 2026-11-05. Items marked *not built* are planned and not in the repo.

## Agents

| Agent | Purpose | MCP servers used | Status |
|---|---|---|---|
| `seo-orchestrator` | Plans a run, picks domain agents, synthesizes | none directly | not built (commands call the domain agents directly for now) |
| `search-analyst` | Search Console, Bing, and Yandex analysis, reconciliation | google, bing, yandex | built |
| `traffic-analyst` | GA4 and Metrica traffic, attribution, AI referrals | google (GA4), yandex (Metrica) | built |
| `visibility-analyst` | GEO, AIO, AEO from crawl data and access checks | crawl | built |
| `performance-analyst` | Lab and field performance for sampled URLs | performance | built |
| `evidence-auditor` | Checks evidence coverage and labels before delivery | core (reads report) | built |

Rules for all agents: read the relevant skill first; never call write tools directly (they run only through the approval flow); report missing sources explicitly; keep measured facts apart from inferred findings; state samples and date ranges.

## Skill standard

Claude Code loads skills one folder deep, so every `skills/<domain>/` is listed under `skills` in `.claude-plugin/plugin.json`; a skill may not have a command's name. Each skill is `skills/<domain>/<name>/SKILL.md` with frontmatter (`name`, `description`) and these sections in order: Purpose, When to use, Inputs, Tools, Method, Evidence rules, Output schema, Quality checks, Missing and failed data.

## Skill inventory

| Skill | Status | Notes |
|---|---|---|
| `seo/query-analysis` | built | Striking-distance queries (position 8–20, 100+ impressions). Project thresholds. |
| `seo/sitemap-reconciliation` | built | Sitemap vs Search Console, Bing, and Yandex snapshot. |
| `seo/indexation-analysis` | built (tool only) | Uses `google_gsc_inspect_url` for a sample. Results are not stored yet. |
| `seo/schema-generation` | built | Page facts only; no site changes. |
| `seo/technical-checks` | built | `awesome-seo technical-audit`. |
| `geo/citation-readiness` | built | Thin content, author and date presence (JSON-LD). |
| `geo/entity-consistency` | built | Organization and WebSite JSON-LD compared across pages. |
| `aio/crawler-access` | built | AI user agents on samples; llms.txt. |
| `aio/machine-readable-content` | built | JSON-LD presence, one H1, heading skips. |
| `aio/source-attribution` | built | Author and date signals (JSON-LD only). |
| `aeo/structured-data-validation` | built | Syntax errors kept separate from missing recommended properties. |
| `aeo/answer-coverage` | built (counts only) | FAQPage count; question-query join not done. |
| `aeo/faq-quality` | built | FAQPage JSON-LD: incomplete, short and shared questions. Not compared with visible text. |
| `analytics/organic-attribution` | built | GA4 sessions and pages for the period. |
| `analytics/ai-referral-traffic` | built | AI host list in `knowledge/ai-referrers.md`. |
| `performance/cwv-diagnosis` | built | Field first, then lab; local fallback is lab only. |
| `ecommerce/merchant-feed-health` | built | Verified live on a test Merchant account. |
| `intelligence/evidence-validation` | built (in code) | `validateFindings`. |
| `intelligence/report-generation` | built (in code) | `buildSeoAuditReport` and `buildGeoReport`. |
| `intelligence/opportunity-scoring` | built | "Opportunities" section of `awesome-seo seo-audit`: click gap against the site's own rate at the same position. Project-defined. |

## Commands

| Command | Runs | Status |
|---|---|---|
| `/sitemap-sync` | `crawl_discover_sitemap`, then `awesome-seo sitemap-ingest` | built |
| `/seo-audit` | Search Console, GA4, Bing, Yandex, sitemap; `awesome-seo seo-audit` | built |
| `/crawl-run` | `crawl_fetch_pages`, then `awesome-seo crawl-ingest` | built |
| `/technical-audit` | `awesome-seo technical-audit` on the stored crawl run (skill `seo/technical-checks`) | built |
| `/geo-audit` | `crawl_check_access` saved to `data/access/`, then `awesome-seo geo-audit --access` (all GEO, AIO, AEO sections) | built |
| `/aio-audit` | same report; AIO sections | built |
| `/hreflang-audit` | technical audit; Hreflang section | built |
| `/aeo-audit` | same report; AEO sections | built |
| `/perf-audit` | PSI, CrUX, local fallback | built |
| `/ecommerce-audit` | Merchant issues | built |
| `/approve-action` | list, approve, reject, execute, verify, record | built |
| `/sitemap-generate` | `awesome-seo sitemap-generate` | built |
| `/schema-generate` | skill `seo/schema-generation` | built |
| `/page-audit` | one URL: extract, PSI, CrUX | built |
| `/seo-setup` | `awesome-seo config`, `migrate`, `seed`, connection check | built |
| `/seo-doctor` | tool versions and connection check | built |
| `/connections-check` | status check for every connection | built |
| `/seo-monitor` | sitemap, crawl, GSC, CrUX, then `awesome-seo monitor`: alerts for what got worse | built |
| `/verify-external` | claude-seo findings written down as claims, then `awesome-seo verify-external`: confirmed, contradicted, not checkable | built |
| `/site-check` | quick general check: all sources, 50-URL sample, `awesome-seo audit --mode quick` | built |
| `/site-audit` | full general audit: all sources, full crawl, render, GSC URLs, diff, `awesome-seo audit --mode deep`, then `evidence-auditor` | built |

## Several sites

`awesome-seo.json` can hold one site, or a list: `{ "sites": [ { "origin": "https://a.example" }, { "origin": "https://b.example" } ] }`. Each entry takes the same fields as the one-site form. All sites share the database and the project's `.env`.

When the file lists several sites, a command that works on a site:

- works on one site per run: the one the user named. If none was named, ask which one; never pick.
- reads that site's settings with `awesome-seo config --origin <origin>` and passes `--origin` to every CLI command.
- puts every file under the site's host: `<host>/` in front of each `output_path` (`<host>/gsc/pages.jsonl`), `data/<host>/` for each `--out`, and reads the files back from there. Without this, one site's snapshot can overwrite or be read as another's.

`crawl-ingest`, `sitemap-ingest` and the access and transport reports refuse a file whose URLs belong to another listed site. Search, analytics and performance files are not checked that way, so the host folder is what keeps them apart.
