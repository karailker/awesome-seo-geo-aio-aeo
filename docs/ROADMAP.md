# Roadmap

Status: **Current phase: P12 (in progress); Competitive plan Phase 0 done; Phase 1 done (PR #2 merged 2026-12-12, review fixes in PR #4 on 2026-12-16; `node:sqlite` deferred to Phase 4 or later); Phase 2 done (2026-12-24); Phases 3 and 4 done (2026-12-24)**. Done: P0–P11 (P9 read-only part done and verified on a test Merchant account; P10 live-tested, with a Yandex write blocked by a provider outage). Added in P12 so far: `/connections-check`, `awesome-seo.json` project settings, `awesome-seo audit`, `/site-check` and `/site-audit`. Parity with claude-seo (`docs/research/2026-12-05-claude-seo-parity-plan.md`, approved 2026-12-05): phases A (page signals), B (internal link graph) C (transport, raw versus rendered) D (hreflang, sitemap, schema) and E (drift, CrUX history) done; F (score and action plan, `docs/SCORING.md`; single page, setup, doctor) done. (CrUX History confirmed live). Competitive plan (`docs/plans/2026-12-11-competitive-plan.md`): Phase 0 (CI, gitleaks, operational data scrub, doc drift, project files, release-check changelog) done. Last change: 2026-12-12. Details per phase below; the current repo state is in `STATUS.md`.

Update the status line when a phase is complete. Phases are sequential unless noted.

## P0: Scaffold ✅

Deliverables:
- Root `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `vitest.workspace.ts`
- `.claude-plugin/plugin.json` (entries for all MCP servers, even if stubs; the plugin's servers live here, not in a root `.mcp.json`)
- `mcp-servers/crawl/pyproject.toml` (uv) with FastMCP
- Stub MCP servers for google, yandex, bing, performance, crawl, each exposing `*_health` and `*_capabilities`
- `packages/core` with an empty exported module and one test
- `.gitignore`, `.env.example` (variable names only), `README.md`
- `CLAUDE.md` commands section filled in with real commands

Done when:
- `pnpm install`, `pnpm -r build`, `pnpm -r test` succeed
- `cd mcp-servers/crawl && uv run pytest` succeeds
- The plugin loads in Claude Code and all MCP servers start
- Calling `*_health` on each server returns OK

## P1: Core and SQLite ✅

Deliverables:
- Drizzle schema and versioned migrations for: `sites`, `site_properties`, `connections`, `pages`, `observations`, `api_cache`, `schema_migrations`
- Store service with WAL mode, foreign keys on, transaction helpers
- Zod schemas for `Observation`, `Page`, `Site`
- Observation normalization helpers
- `scripts/migrate.ts`
- Seed script that creates the single site from config

Done when:
- Migrations apply to an empty DB and are idempotent
- Store tests cover insert, upsert, foreign key enforcement, and transaction rollback

## P2: Sitemap discovery ✅

Deliverables:
- `crawl_discover_sitemap` tool: resolves sitemap index recursively, returns URLs with `lastmod`, enforces the URL cap, records errors
- `core` ingest of discovered URLs into `pages` with `source='sitemap'`
- `/sitemap-sync` command

Done when:
- Fixture-based tests cover: plain sitemap, sitemap index, gzip sitemap, malformed XML, unreachable child sitemap
- `/sitemap-sync` on fixtures updates `pages` correctly and is idempotent

## P3: Search Console vertical slice ✅

Verification notes (2026-11-05): fixtures cover auth, client, tools, ingest, reconciliation, report, and the evidence gate. Live: `sites.list`, `sitemaps`, and `searchAnalytics` (page and query dimensions) run against a Search Console domain property with read-only scope. Not verified: URL Inspection (not called live). VERIFY: URL Inspection quota is 2000 requests per property per day and 600 per minute; the searchAnalytics row limit is 25000 per request; the data delay is typically 2-3 days. All three come from the public docs and need re-checking before reliance.

Deliverables:
- `google` MCP: `google_gsc_list_properties`, `google_gsc_search_analytics`, `google_gsc_inspect_url`, `google_gsc_list_sitemaps`
- Auth via service account (credential reference in SQLite, key file outside the repo)
- `search-analyst` agent
- Skills: `seo/technical-checks`, `seo/indexation-analysis`, `seo/query-analysis`, `seo/sitemap-reconciliation`
- `intelligence/evidence-validation`, `intelligence/report-generation`
- `evidence-auditor` agent
- `/seo-audit` command (search-only scope for now)

Done when:
- `/seo-audit` on recorded GSC fixtures produces a report where every finding cites observations
- Sitemap vs. GSC reconciliation identifies URLs present in one and not the other
- Missing GSC access produces an explicit "not available" section, not an error or a guess
- `VERIFY:` notes exist for URL Inspection quotas

## P4: Full crawler ✅

Verification notes (2026-11-05): crawler tests (36) run against a local HTTP server in `tests/conftest.py`, with no external network. Live: five sitemap URLs of a test site were crawled (5 of 5 status 200, robots allowed) and ingested. Not done in P4: the `seo-audit` report does not yet use crawl data. The `technical-audit` skill is written, but its report section is not implemented.

Deliverables:
- `crawl_fetch_pages`: robots.txt compliance, per-host rate limit, identifiable UA, timeout and retry policy, JSONL output, optional gzipped raw HTML (off by default)
- `crawl_extract_structured_data`: JSON-LD, microdata, RDFa via extruct; title, meta description, canonical, hreflang, `lang`, heading outline, word count, content hash
- `crawl_check_access`: robots rules for GPTBot, ClaudeBot, PerplexityBot, Google-Extended, CCBot, and other known AI user agents; `llms.txt` presence and basic validity
- `core` ingest of crawl JSONL into `crawl_runs` and `crawl_results`
- `/crawl-run` command

Done when:
- Local test HTTP server fixtures cover: robots disallow, redirect chains, 404/500, JSON-LD and microdata, missing canonical, duplicate titles
- Crawler never exceeds the per-host rate limit in tests
- Two runs of the same fixture produce identical content hashes

## P5: Performance ✅

Verification notes (2026-11-05): PSI, local Lighthouse, and the PSI-to-local fallback are verified live. CrUX is verified live: the key's API restriction was fixed by the user, and a real high-traffic origin (`https://web.dev`) returned field metrics that match the mapper; the fixture is a recorded response. `/perf-audit` was run end to end on 5 sampled URLs and produced a report in `data/reports/`.

Deliverables:
- `performance_psi_run`: PageSpeed Insights API, returns lab and field data separately
- `performance_lighthouse_local_run`: local fallback, triggered when PSI fails, quota is exhausted, or the user requests it; output tagged `source: "lighthouse-local"`
- `performance_crux_query`: origin-level field data
- `performance-analyst` agent and `performance/cwv-diagnosis` skill
- `/perf-audit` command

Done when:
- Fallback test: simulated PSI failure triggers local path and correct `source` tagging
- Lab and field fields never share a name
- `VERIFY:` notes for PSI quota and CrUX endpoints

## P6: GEO, AIO, AEO ✅

Verification notes (2026-11-06): `geo-audit` run end to end on a live crawl (500 of 500 URLs, status completed) with a live `crawl_check_access` result (10 AI user agents, all allowed on the 2-URL sample; llms.txt valid). The report warns that the sitemap equals the URL cap (500). Core tests cover measured derivation, idempotency, robots-unknown handling, access ingest (through `geo-audit --access`), the report sections, and the CLI (`src/cli.test.ts`: migrate, `geo-audit --access`, usage and unseeded-site errors). Known limits, all open: JS-only FAQ schema is not visible to the static crawl; discovery stops at `url_cap`. Added 2026-12-24: `geo/entity-consistency` (skill on the existing `geo-entity-conflict` and `geo-no-sameas` checks) and `aeo/faq-quality` (three checks on FAQPage JSON-LD, golden cases in `golden.json`). Not measured: whether FAQ text is visible on the page.

Deliverables:
- `visibility-analyst` agent
- Skills: `geo/citation-readiness`, `geo/entity-consistency`, `aio/crawler-access`, `aio/machine-readable-content`, `aio/source-attribution`, `aeo/answer-coverage`, `aeo/structured-data-validation`, `aeo/faq-quality`
- Commands: `/geo-audit`, `/aio-audit`, `/aeo-audit`

Done when:
- Each command's report separates what is measured from what is inferred
- Crawler access findings cite the robots rules and the sampled URLs
- Structured data validation distinguishes syntax errors from missing recommended properties

## P7: Analytics ✅

Deliverables:
- `google_ga4_run_report`, `google_ga4_get_metadata` in the google MCP
- `yandex_metrica_report` in the yandex MCP
- `traffic-analyst` agent
- Skills: `analytics/organic-attribution`, `analytics/ai-referral-traffic`
- Included in `/seo-audit` when connections exist

Done when:
- AI referral sources are classified by a documented source list in `knowledge/`
- Traffic findings cite GA4 or Metrica observations with the date range stated

## P8: Bing and Yandex Webmaster ✅

Deliverables:
- `bing_search_stats`, `bing_page_stats`, `bing_url_info`
- `yandex_webmaster_host_summary`, `yandex_webmaster_search_queries`, `yandex_webmaster_indexing`
- Integrated into `search-analyst` and `sitemap-reconciliation`

Done when:
- Reconciliation works across all three search sources
- Each source's quota and endpoint version is marked `VERIFY:`

## P9: Merchant Center (read-only part done: verified live on a test Merchant account, 2026-11-22)

Deliverables:
- `google_merchant_list_products`, `google_merchant_list_product_issues`
- Skill: `ecommerce/merchant-feed-health`
- Included in `/ecommerce-audit` (add this command in this phase)

Done when:
- Product issues are grouped by type and linked to product IDs and affected URLs when available
- `VERIFY:` the current Merchant API version and migration status

## P10: Approval engine and write tools ✅ (live: GSC verified; Bing call accepted but unconfirmed; Yandex write blocked by a provider outage, retry later)

Deliverables:
- `action_proposals`, `approvals`, `execution_logs` tables
- `core` approval engine: create proposal, compute payload hash, approve, verify hash before execution, expire
- `hooks/hooks.json` and `hooks/scripts/validate-approval.mjs` for pre-tool-use checks on write tools
- Write tools: `google_gsc_submit_sitemap`, `yandex_webmaster_add_sitemap`, `bing_submit_url`, `google_merchant_update_product`
- `/approve-action` command

Done when:
- A write tool called without an approved proposal is blocked (tested)
- Changing the payload after approval blocks execution (tested)
- Expired proposals cannot execute (tested)
- Execution result is verified and logged

## P11: Evaluation ✅

Deliverables:
- Golden dataset: a test site with known issues and expected findings, stored under `tests/evaluation/`
- Evaluation runner that compares findings to expected results and reports precision and recall per category
- Reproducibility check: same fixtures, same findings
- Evidence coverage check: fails if any finding lacks evidence

Done when:
- Evaluation runs in CI-less local mode with one command
- Thresholds are documented in `docs/SECURITY-AND-APPROVAL.md` or a new `docs/EVALUATION.md`

## P12: Reporting and polish

Deliverables:
- `intelligence/opportunity-scoring` and a documented scoring method in `docs/SCORING.md` (done 2026-12-24: "Opportunities" section of the SEO audit)
- `/connections-check` command
- Report templates in English with sections: scope, data sources and date ranges, missing data, findings with evidence, opportunities, limitations
- README with setup instructions for each credential type

Done when:
- A full run (`/seo-audit`, `/geo-audit`, `/aio-audit`, `/aeo-audit`, `/perf-audit`) on the test site produces reports without manual fixes
- README setup can be followed by a new user without help

## Competitive plan: VERIFY list

- `VERIFY:` approval hook (`hooks/hooks.json`): exec form (`args`) has no documented minimum Claude Code version, and `onFailure: "block"` needs 2.1.295 or later. Older versions were not tried. Hooks page read 2026-12-24. Phase 4 item 4.6.
- `VERIFY:` whether native Windows needs `cmd /c` for the plugin's `npx` MCP servers: the Claude Code MCP and plugin pages did not say (2026-12-24). Not covered by CI. Phase 4 item 4.6.
- `VERIFY:` Bing `GetLinkCounts` and `GetUrlLinks` (`mcp-servers/bing/src/tools.ts`): method and field names. Only the empty `{Links, TotalPages}` answer was seen live (2026-12-24). Phase 3 item 3.7.
- `VERIFY:` Common Crawl domain ranks file location and columns (`mcp-servers/crawl/src/crawl_server/commoncrawl.py`); checked against release cc-main-2026-oct-nov-dec on 2026-12-24. Phase 3 item 3.7.
- `VERIFY:` agent readiness conventions checked by `crawl_check_access` (`mcp-servers/crawl/src/crawl_server/access.py`): `Content-Signal`, `llms-full.txt`, `Accept: text/markdown`, `rel="alternate" type="text/markdown"` and the `/.well-known` paths. Phase 3 item 3.6.

- `VERIFY:` Core Web Vitals good and poor limits used by `awesome-seo monitor` (`packages/core/src/monitor.ts`): LCP 2500/4000 ms, INP 200/500 ms, CLS 0.1/0.25, as published on web.dev. Phase 4 item 4.3.
- `VERIFY:` the two ways to schedule `/seo-monitor` in `docs/MONITORING.md` (cron with `claude -p`, Claude Code scheduled tasks); neither was run.
- `VERIFY:` whether a `readOnlyHint` annotation makes Claude Code run MCP calls concurrently (`docs/PERFORMANCE.md`). Phase 4 item 4.4.
- Decision (2026-12-16, owner): keep `better-sqlite3`. Revisit `node:sqlite` at Phase 4 at the earliest, as its own change with a storage migration plan.
- `VERIFY:` `awesome-seo doctor` install commands (`packages/core/src/doctor.ts`). Checked 2026-12-16: winget `OpenJS.NodeJS.LTS` and `Google.Chrome`. Not checked: brew `node@22` (keg-only, `brew link --force` added), brew `uv`, brew cask `google-chrome`, pipx `uv`. No winget id for uv; the guide points to the official docs.
- `VERIFY:` PageSpeed Insights without an API key. Google's get-started page says a key is recommended for frequent queries and gives no keyless number. The ~400 requests/day figure comes from a third-party vendor and is not confirmed. Endpoint version in `mcp-servers/performance/src/psi.ts` is also unchecked. Phase 1 item 1.3.
- Verified 2026-12-24: the account checks used by `awesome-seo auth` (`packages/core/src/auth/flows.ts`: Bing `GetUserSites`, CrUX `records:queryRecord`, Yandex Webmaster `/v4/user`, Metrica `management/v1/counters`) refused made-up keys with 400 or 403, and the published CLI accepted real ones.
- `VERIFY:` Yandex device code flow (`packages/core/src/auth/yandex.ts`), from https://yandex.com/dev/id/doc/en/codes/screen-code-oauth; not yet run live.
- `VERIFY:` whether Google sends `refresh_token_expires_in` for a consent screen in "Testing" (7-day limit per https://developers.google.com/identity/protocols/oauth2, read 2026-12-24); `auth status` shows the date only when it does.
- `VERIFY:` impersonated tokens for the Search Console, Analytics and Merchant scopes (`packages/core/src/auth/google.ts`): the IAM docs show only the cloud-platform scope; not yet run live.
- `VERIFY:` the gcloud setup (`packages/core/src/auth/gcloud.ts`) ran in a real project on 2026-12-24 (Google Cloud SDK 596.0.1): APIs, service account, key file and API key were made, and CrUX accepted the key. Not run: the impersonation fallback, `gcloud auth login` from inside the command, and `gcloud.cmd` through the Windows shell.
