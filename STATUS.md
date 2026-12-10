# STATUS

Date: 2026-12-08. Phase: P12 and claude-seo parity (phases A–F done, `docs/research/2026-12-05-claude-seo-parity-plan.md`). Plugin 0.2.5 was published (tag v0.2.5); its headless `/site-check` on erolav.com did not finish because the site rate-limits the crawler. Plugin 0.2.6 and core 0.2.8 are published (tag v0.2.6). On it, `/connections-check` passed and `/site-check` on erolav.com finished in about 5 minutes; its report step was run by hand because the headless permission list blocked the CLI. Core 0.2.9 (published) fixes a false sitemap alarm found there. On 2026-12-06 `/site-audit` (27 minutes), `/page-audit`, `/sitemap-generate` and `/schema-generate` were run headless on bulmacalig.com and worked. Core 0.2.10 and plugin 0.2.7 (published, tag v0.2.7) fix what they showed: noindex split by sitemap membership, sitemap coverage in the report and score label, title and description lengths from the crawler, `lastmod` copied from the site's sitemap, output language rule, wrong URL-cap wording. One `/sitemap-generate` run did not exit for about 6 minutes after its output; two repeats exited normally and the cause is unknown. Plugin 0.2.8 adds the optional crawl signature for a Shopify store you own (crawler only, no npm package changes): erolav.com rate-limited unsigned requests after 2 pages, and a signed 500 URL crawl on 2026-12-07 got no 429 (497 fetched, 3 URLs answered 404). Headless Chrome renders are not signed. A comparison with claude-seo on 8 erolav.com pages (2026-12-08) showed false findings in our technical audit (query variants, percent-encoding case, redirected duplicates, stale sitemap membership); plugin 0.2.9 and core 0.2.11 fix them and add main-content word count and heading order, a lazy first image check and a links-without-text check. A full test of the plugin followed (`docs/research/2026-12-08-full-test-matrix.md`). Plugin 0.2.10, core 0.2.12 and the MCP packages 0.2.3 fix what it found: repeated search collections added together, unregistered skills, a wrong lazy-image check, a lost URL cap, the default crawl run, a failing command step, performance, Merchant and change sections missing from the audit, server versions, and an approval check inside the write tools. Plugin 0.2.11, core 0.2.13 and performance 0.2.4 fix what the live check of 0.2.10 left: Bing pages outside the period in the reconciliation, missing-data gaps, a score of 100 with findings, and performance results that had to be saved by hand. Plugin 0.2.12, core 0.2.14 and the Google, Bing and Yandex packages 0.2.4 make an approval good for one write and let the crawler's access and transport checks save their own results. Plugin 0.2.13 and Bing 0.2.5 stop counting tracking images inside `<noscript>` as page images and report an accepted Bing submission as submitted. Plugin 0.2.14 and core 0.2.15 add template-group analysis (phase G1) to the technical audit and a per-site `thinContentWords` setting; a comparison run of claude-seo on bulmacalig.com is recorded in `docs/research/2026-12-09-claude-seo-gap-plan.md`. The same release adds `audit --json` with `audit-validate` (G4), the `fixes` fix kit (G3), and a Merchant report that separates free listings from ad surfaces (google 0.2.5). Plugin is distributed through the marketplace (`awesome-seo-marketplace`) and npm.

## Phases

| Phase | State | What is in the repo |
|---|---|---|
| P0 Scaffold | done | Workspace, plugin manifests, docs |
| P1 Core and SQLite | done | Drizzle schema, migrations 0000–0005, store (WAL, foreign keys), Zod schemas, `awesome-seo migrate`, `seed` |
| P2 Sitemap discovery | done | `crawl_discover_sitemap`, `awesome-seo sitemap-ingest`, `/sitemap-sync` |
| P3 Search Console | done | `google_gsc_*`, GSC ingest, `awesome-seo seo-audit`, `/seo-audit` (search part) |
| P4 Full crawler | done | `crawl_fetch_pages` (opt-in `render`), `crawl_extract_structured_data`, `crawl_check_access`, `crawl_check_transport`, `crawl-ingest`, `technical-audit`, `/crawl-run`, `/technical-audit` |
| P5 Performance | done | `performance_psi_run` (local fallback), `performance_crux_query`, `performance_crux_history`, `performance_lighthouse_local_run`, `/perf-audit` |
| P6 GEO, AIO, AEO | done, two skills deferred | `awesome-seo geo-audit [--access]`, `/geo-audit`, `/aio-audit`, `/aeo-audit`, `visibility-analyst`; `entity-consistency` and `faq-quality` not built |
| P7 Analytics | done | GA4 tools and ingest, Metrica tool and ingest, AI referral traffic, traffic section in `seo-audit` |
| P8 Bing and Yandex Webmaster | done | Bing tools and ingest; Yandex Webmaster tools (incl. in-search samples); three-source reconciliation |
| P9 Merchant Center | done (read-only) | `google_merchant_list_products`, `google_merchant_list_product_issues`, `/ecommerce-audit`. Verified live on the erolav Merchant account (234 products). The bulmacalig site sells no products, so its service account has no Merchant access |
| P10 Approval and write tools | done | Approval engine (migration 0003), PreToolUse gate, `approval` CLI, `/approve-action`, three write tools |
| P11 Evaluation | done | `corepack pnpm evaluate`: golden dataset (`packages/core/tests/evaluation/golden.json`), precision and recall per finding category, evidence coverage and reproducibility checks. See `docs/EVALUATION.md` |
| P12 Reporting and polish | in progress | Done: `/connections-check`, `awesome-seo.json` + `awesome-seo config`, `awesome-seo audit`, `/site-check` (quick) and `/site-audit` (deep), `render-urls`, `crawl-merge`, `diff`, `gsc-urls`. Open: scoring doc (`docs/SCORING.md`), opportunity scoring, README setup per credential review |

## Packages and distribution

| Package | Version in the repo | Notes |
|---|---|---|
| `@karailker/awesome-seo-core` | 0.2.15 | New CLI commands and technical checks, schema version 5 |
| `@karailker/awesome-seo-mcp-google` | 0.2.5 | Merchant pagination, health variables |
| `@karailker/awesome-seo-mcp-performance` | 0.2.4 | `performance_crux_history` |
| `@karailker/awesome-seo-mcp-bing`, `-yandex` | 0.2.5, 0.2.4 | Republished because they pin the exact core version |

- Plugin manifest `.claude-plugin/plugin.json` (0.2.0) declares the five MCP servers. The root `.mcp.json` was removed. A project-scope copy of the write servers used tool names that the approval hook does not match, so writes ran ungated in the repo directory.
- The crawl server writes under `${CLAUDE_PROJECT_DIR}/data` (`AWESOME_SEO_DATA_DIR`). Takes effect after a Claude Code restart.
- Hook: `hooks/scripts/validate-approval.sh` is executable in git (mode 100755) and is run through `bash` from `hooks/hooks.json`. Before this fix the marketplace clone ran it without execute permission, the launch failed with exit 126, and the write tool ran unguarded.
- Verified 2026-11-06 in a headless session: an unapproved `bing_submit_url` call with the plugin tool name is blocked before it reaches Bing.
- Marketplace: `.claude-plugin/marketplace.json` at the repo root (plugin source `./`). Installed from GitHub; the local-path install failed on WSL symlinks in `node_modules`.

## Tests

- 2026-11-06: core 73 (Vitest, 13 files, includes `src/cli.test.ts` with 8 CLI tests), performance 19. Typecheck passes.
- 2026-11-06 (before the 0.2.4 release): core 90 (Vitest, 14 files), performance 19, yandex 20, bing 9, google 22, crawl 48 (pytest). Typecheck, build and `claude plugin validate .` pass. Packed core 0.2.4 installed in a clean directory and smoke-tested.
- 2026-11-23: core 217 (Vitest), google 28, yandex 20, bing 9, performance 19, crawl 53 (pytest), evaluation 14. `corepack pnpm verify`, `corepack pnpm evaluate` and `claude plugin validate .` pass. `/site-check` and `/site-audit` are covered by structure tests (every tool, CLI command and path they name exists) and the `audit` CLI by tests; the commands themselves have not yet been run end to end inside Claude Code.
- 2026-12-05: core 248, google 28, yandex 20, bing 9, performance 21, crawl 60, evaluation 14. The packed core installs in a clean folder and runs `migrate` and `seed`.
- 2026-12-05: crawl 65, core 250. Live: 12 erolav.com URLs; the crawl stopped after 3 rate-limited URLs and wrote 7 as `NOT_REQUESTED` (about 3 minutes). Why the site limits the crawler is unknown.
- `claude plugin validate .` passes with warnings.

## Live checks done (read-only unless noted)

- Search Console: sites, sitemaps, search analytics (page and query) on `sc-domain:bulmacalig.com`.
- GA4 property 552874034: metadata, page and session-source reports. October 2026: 619 sessions, 14 from chatgpt.com.
- Yandex Metrica counter 113337943: traffic sources, October 2026: 396 visits.
- Yandex Webmaster (2026-11-06): all three hosts `verified: true` after DNS verification (`yandex-verification` TXT on `bulmacalig.com`). Host summary: SQI 0, 29 searchable pages, 461 excluded. Yandex lists `sitemap-sozluk-1.xml` with 19,614 URLs, while our crawl caps at 500. Earlier `verified: false` readings came from a plugin bug (fixed in 0.1.1).
- Bing Webmaster: site list, rank and traffic (31 days), page stats (8 rows), URL info, quota.
- PageSpeed Insights (lab), CrUX (field) and local Lighthouse on `www.bulmacalig.com`.
- BulmacaLig crawl (`https://www.bulmacalig.com`, 2026-11-06): sitemap index with 3 children, discovery capped at 500 URLs, 500 of 500 fetched (status completed, 0 robots blocks, 0 errors). Crawl run `2026-11-06T163038Z-0504`.
- BulmacaLig GEO report (core 0.2.1 + local 0.2.2 build): robots readable, llms.txt valid, 10 AI user agents allowed on the 2-URL sample. Warning shown: sitemap equals the URL cap (500).

Live writes (each approved by the user for the test):
- Google Search Console, `sitemap-pages.xml`: success, verified.
- Bing SubmitUrl, `https://www.bulmacalig.com/kare`: call succeeded; the owner sees the submission in Bing (12:42 local time). `GetUrlInfo` last crawl not checked since the Bing key is not set in the plugin's server environment. Acceptance is not confirmed by the API.
- Yandex Webmaster add sitemap, `sitemap-pages.xml`: POST returned 405 (route closed; `OPTIONS` says `Allow: GET`). Recorded as failure. Retry later with a new proposal.

## Known gaps

- **Credentials**: plugin servers read keys from the shell environment at Claude Code start. `~/.bashrc` loads `~/.config/awesome-seo/*.env`. Verified 2026-11-06: Bing, Yandex, Google, PageSpeed and CrUX `true`.
- **Yandex write**: closed for now. Yandex Webmaster write endpoints are disabled by the provider after an attack; sitemap POST returns 405 (`Allow: GET`). Proposal `094007e9-a790-40bc-95ba-8e33a6eb7210` was approved and recorded as `failed` (2026-11-06 17:25Z). `sitemap-pages.xml` is already registered on the host (source WEBMASTER, 31 URLs, 0 errors), so no add is needed. Do not send new Yandex write requests until the provider re-enables them.
- **Bing acceptance**: not confirmed by the API. `GetUrlInfo` for `https://www.bulmacalig.com/kare` shows `LastCrawledDate` 2026-10-09 (2026-11-06). The Bing panel lists the `/kare` submission (2026-11-05 12:42 local). The `bing-webmaster` `get_fetched_urls` call returned an empty list for both host variants, and `get_fetched_url_details` failed. Crawl status is still open; the owner can check the panel's status text.
- **JS-rendered content**: the crawler reads static HTML by default. `render=true` (`crawl_fetch_pages`, `crawl_extract_structured_data`) loads the page in the system Chrome and extracts the DOM after scripts ran (`b8e0f42`). Checked live: `/sss` has `FAQPage` only with render. Active in the installed plugin after an update and a Claude Code restart. Chrome also requests the page's assets; the per-host limit does not cover those. Off by default.
- **Sitemap size**: discovery stops at `url_cap` (500). BulmacaLig's sitemap indexes list far more URLs, so a 500-URL audit is a sample. Raising the cap raises crawl time (about 1 request per second per host).
- **Long crawl calls**: a 500-URL `crawl_fetch_pages` call exceeds the MCP call timeout and is moved to the background. The result arrives as a task notification.
- Search Console: one request per call (25 000 rows max, no paging).
- GA4 page report is one request (100 000 rows max, no paging).
- The first GSC execution log row (`5c772bcc`) keeps record-time values; its real submit time was 09:37:03.790Z (Search Console `lastSubmitted`).
- Pages removed from a sitemap are not marked stale.
- Yandex per-URL data is a snapshot (in-search samples); there is no date range for it.
- Crawler `AWESOME_SEO_CONTACT_URL` is unset, so the User-Agent carries a placeholder. Set it before a larger crawl.
- Every VERIFY-marked endpoint, quota, and rule is unconfirmed against vendor documentation. See `grep -rn VERIFY`.

## Open decisions

1. Rotate the secrets pasted in chat during this project: Yandex client secret and tokens, Bing API key, PageSpeed and CrUX keys.

## Credentials and local files (not in the repo)

- `~/.config/awesome-seo/gsc-service-account.json` (service account key, mode 600)
- `~/.config/awesome-seo/performance.env`, `yandex.env`, `bing.env` (mode 600). Loaded into the shell by `~/.bashrc` (snippet marked `awesome-seo plugin credentials`); the plugin's servers read them from the environment.
- `~/Downloads`: the OAuth client JSON (`client_secret_2_...json`) is unused and remains there.

## Toolchain

pnpm 12.16.1 (corepack), Node 24.22.0, uv (Python 3.12.14 for the crawler), Claude Code 2.1.308, Google Chrome 155 (`/usr/bin/google-chrome`). SQLite 3.53.4 (better-sqlite3 13.0.3). Crawler: selectolax 1.0.2 (lexbor), extruct 0.18.0, httpx. Performance: lighthouse 13.6.0, chrome-launcher 1.2.2.
