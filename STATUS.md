# STATUS

Date: 2026-12-25. Phase: P12 and competitive plan Phases 1 and 2 done (zero-config first run in PR #2 and #4; product page, sample reports, benchmark and page checks in PR #3). Phase 3 slice A done (action plan, hreflang audit, HTML report in PR #11) slice B done (content and intent, entity, agent readiness checks in PR #13) and slice C done (images, links and query clusters in PR #15), which completes Phase 3. Phase 4 slice A (several sites, CI on three platforms) is done in PR #17 and slice B (account setup, login and renewal, Google through gcloud or OAuth) in PR #19, and slice C (large sites, resumable crawls, monitoring; parallel collection measured and left sequential) in PR #21, which completes Phase 4. Phase 5 item 5.1 (second opinion on a claude-seo audit) is done in PR #23. Opportunity scoring, the two deferred P6 skills and plan items 5.4 and 5.5 are done in PR #25. The second benchmark round and the fixes from a full audit run are in PR #27, #28, #30 and #31. The full report rebuilt from the same data passed the evidence check; P12 stays open because the README setup criterion is only partly met. Plugin 0.2.26 and core 0.2.27 are published; see `CHANGELOG.md` for release history.

## Phases

| Phase | State | What is in the repo |
|---|---|---|
| P0 Scaffold | done | Workspace, plugin manifests, docs |
| P1 Core and SQLite | done | Drizzle schema, migrations 0000–0005, store (WAL, foreign keys), Zod schemas, `awesome-seo migrate`, `seed` |
| P2 Sitemap discovery | done | `crawl_discover_sitemap`, `awesome-seo sitemap-ingest`, `/sitemap-sync` |
| P3 Search Console | done | `google_gsc_*`, GSC ingest, `awesome-seo seo-audit`, `/seo-audit` (search part) |
| P4 Full crawler | done | `crawl_fetch_pages` (opt-in `render`), `crawl_extract_structured_data`, `crawl_check_access`, `crawl_check_transport`, `crawl-ingest`, `technical-audit`, `/crawl-run`, `/technical-audit` |
| P5 Performance | done | `performance_psi_run` (local fallback), `performance_crux_query`, `performance_crux_history`, `performance_lighthouse_local_run`, `/perf-audit` |
| P6 GEO, AIO, AEO | done | `awesome-seo geo-audit [--access]`, `/geo-audit`, `/aio-audit`, `/aeo-audit`, `visibility-analyst`, skills incl. `entity-consistency` and `faq-quality` |
| P7 Analytics | done | GA4 tools and ingest, Metrica tool and ingest, AI referral traffic, traffic section in `seo-audit` |
| P8 Bing and Yandex Webmaster | done | Bing tools and ingest; Yandex Webmaster tools (incl. in-search samples); three-source reconciliation |
| P9 Merchant Center | done (read-only) | `google_merchant_list_products`, `google_merchant_list_product_issues`, `/ecommerce-audit` |
| P10 Approval and write tools | done | Approval engine (migration 0003), PreToolUse gate, `approval` CLI, `/approve-action`, write tools |
| P11 Evaluation | done | `corepack pnpm evaluate`: golden dataset (`packages/core/tests/evaluation/golden.json`), precision and recall per finding category, evidence coverage and reproducibility checks. See `docs/EVALUATION.md` |
| P12 Reporting and polish | in progress | Done: `/connections-check`, `awesome-seo.json` + `awesome-seo config`, `awesome-seo audit`, `/site-check` (quick) and `/site-audit` (deep), `render-urls`, `crawl-merge`, `diff`, `gsc-urls`, `audit --json`, `audit-validate`, `fixes`, opportunity scoring |
| Plan 5.1 Second opinion | done | `/verify-external`, `awesome-seo verify-external`: a claude-seo audit's findings checked against our crawl (`docs/VERIFY-EXTERNAL.md`) |
| Plan 5.4 Feedback loop | done | False-positive issue to failing case to fix: `docs/EVALUATION.md`, `.github/ISSUE_TEMPLATE/false-positive.yml` |
| Plan 5.5 Metrics | done | `corepack pnpm metrics` (`scripts/metrics.mjs`), run by hand, writes `data/metrics.csv` |

## Packages and distribution

| Package | Version in the repo | Notes |
|---|---|---|
| `@karailker/awesome-seo-core` | 0.2.27 | CLI commands, click-gap opportunities, FAQ markup checks, `verify-external`, `monitor` and `sample-urls`, `auth` (accounts and keys), technical audit with page and image checks, action plan, HTML report, content, entity and agent readiness checks, query clusters, inbound links, several sites, schema version 5 |
| `@karailker/awesome-seo-mcp-google` | 0.2.8 | Merchant pagination, per-destination issues; key file, OAuth sign-in or impersonation; a truncated Search Console file is marked |
| `@karailker/awesome-seo-mcp-performance` | 0.2.6 | `performance_crux_history` |
| `@karailker/awesome-seo-mcp-bing`, `-yandex` | 0.2.8, 0.2.6 | `bing_inbound_links`; authentication errors name the login command |

- Plugin manifest `.claude-plugin/plugin.json` (0.2.26) declares the five MCP servers.
- The crawl server writes under `${CLAUDE_PROJECT_DIR}/data` (`AWESOME_SEO_DATA_DIR`). Takes effect after a Claude Code restart.
- Hook: `hooks/scripts/validate-approval.mjs`, run by `hooks/hooks.json` as `node` with the script in `args` (no shell, so exit code 2 is kept on Windows too) and `onFailure: "block"`.
- Marketplace: `.claude-plugin/marketplace.json` at the repo root (plugin source `./`).

## Tests

- 2026-12-12 baseline: `packages/core` 381 (Vitest, 32 files, incl. `evaluation.test.ts` 14 tests at precision 1.00 / recall 1.00), `mcp-servers/google` 36, `mcp-servers/yandex` 20, `mcp-servers/bing` 10, `mcp-servers/performance` 24, `mcp-servers/crawl` 94 (pytest). `corepack pnpm verify`, `corepack pnpm evaluate`, and `claude plugin validate .` pass.

## Known gaps

- **Yandex write**: Yandex Webmaster write endpoints may return HTTP 405 (`Allow: GET`) depending on provider availability.
- **Bing acceptance**: `bing_submit_url` reports submission acceptance, not crawl completion; `get_fetched_urls` may not list recently submitted URLs immediately.
- **JS-rendered content**: the crawler reads static HTML by default. Opt-in `render=true` (`crawl_fetch_pages`, `crawl_extract_structured_data`) loads the page in system Chrome and extracts the DOM after scripts run. Chrome also requests page assets not covered by the per-host rate limit.
- **Sitemap size**: the commands list up to 50,000 sitemap URLs and fetch at most `url_cap` (default 500, at most 10,000), sampled from every template group. A 50,000-URL site has not been timed.
- **Long crawl calls**: a 500-URL `crawl_fetch_pages` call exceeds the MCP call timeout and runs in the background; results arrive as a task notification.
- **API paging limits**: Search Console returns up to 25,000 rows per request; GA4 page reports return up to 100,000 rows per request.
- **Stale sitemap URLs**: pages removed from a sitemap are not marked stale on re-sync.
- **Yandex per-URL data**: in-search URL samples are a point-in-time snapshot without a date range.
- **Crawler identity**: `AWESOME_SEO_CONTACT_URL` defaults to a placeholder when unset.
- **Unverified quotas**: every `VERIFY:`-marked endpoint, quota, and rule needs confirmation against vendor documentation (`grep -rn VERIFY`).

## Toolchain

pnpm 12.16.1 (corepack), Node 22.18+, uv (Python 3.12+ for the crawler), Claude Code 2.1+. SQLite via `better-sqlite3` and Drizzle ORM. Crawler: `selectolax`, `extruct`, `httpx`. Performance: `lighthouse`, `chrome-launcher`.
