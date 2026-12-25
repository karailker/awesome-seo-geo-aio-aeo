# Changelog

All notable changes to this project are documented in this file.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [0.2.26] - 2026-12-25

### Fixed

- A change report no longer lists a page as changed only because one run rendered it in a browser and the other did not; such pages are compared by status only, and the report says how many.
- Report wording: technical items no longer claim to be counted from crawl rows, a source with nothing stored says it was not collected, the Merchant Center line no longer asks for a variable that may already be set, the question-form query line no longer points to a list that does not exist, and template group shares are not shown as crawl coverage or rounded to 0%.
- Template groups and titles give `noindex` as the reason when a `noindex` page is left out, and the grouped line accounts for every crawled page. Those pages also count as crawled in a group's sitemap coverage.
- Word counts taken from the whole page are no longer called main-content words.
- The traffic section of the SEO report is headed "Traffic", not "Traffic (GA4)", because it also holds Bing and Yandex Metrica figures, and its source line no longer lists crawl and performance as not included.

## [0.2.25] - 2026-12-25

### Changed

- `noindex` pages are no longer reported for a missing canonical, title or description, or for short or shared titles.
- On pages without a `<main>` element, menus, header, footer and aside no longer count towards main-content words, so more pages can be reported as thin. Crawl again to apply it.

### Added

- The four npm packages carry `mcpName`, for the MCP Registry, and their READMEs list the current tools and sign-in options.
- Second benchmark round (`docs/BENCHMARK.md`): 20 pages each from two more sites, including a thin-content gap on pages without `<main>`.

### Fixed

- First-run documentation: the README example, turning on GA4, Yandex and Merchant in `awesome-seo.json`, uninstalling, test order on a fresh clone, and where credentials are kept.
- Search Console URLs crawled only in an older run are no longer reported as not crawled: `gsc-urls` takes `--run`, and `/site-audit` passes it with `--gsc`.
- GA4 or Metrica data from another period is listed under Missing data, not as a source of the report.
- `/site-audit` passes the Search Console file to `gsc-urls` with `--gsc`.
- `/site-check` names the default Search Console and Bing identifiers.

## [0.2.24] - 2026-12-24

### Added

- Opportunities section in the SEO audit: pages and queries ranked by the clicks missing against the site's own median click rate at the same position, each with its observation ids. Zero-click pages and queries at positions 8-20 are now named, with the reason when they are not scored. New finding `gsc-click-gap` and skill `opportunity-scoring` (`docs/SCORING.md`).
- Skills `geo/entity-consistency` and `aeo/faq-quality`. The GEO report now checks the questions in FAQPage JSON-LD: without a question or answer text (`aeo-faq-incomplete`), answers under 5 words (`aeo-faq-short-answer`), and the same question on two or more pages (`aeo-faq-shared-question`).
- `corepack pnpm metrics`, a script the owner runs by hand: one dated row with stars, npm downloads, issues by other people and benchmark precision in a local file. The plugin still has no telemetry (`docs/DEVELOPMENT.md`).
- A false-positive issue becomes a failing test case before the rule is fixed (`docs/EVALUATION.md`); the issue form asks for the version and an anonymised record.

### Fixed

- The GEO report no longer says that entity consistency is not checked.
- `docs/BENCHMARK.md` states what the clean parity page and `pnpm benchmark` really show.
- `SECURITY.md` names the approval hook by its current file name.

## [0.2.23] - 2026-12-24

### Added
- `/verify-external` and `awesome-seo verify-external`: a second opinion on a claude-seo `audit-data.json`. What each finding claims is written down as typed claims and decided from our own crawl: confirmed, contradicted, mixed, partly confirmed or not checkable, with the quoted sentence and the crawl row (`docs/VERIFY-EXTERNAL.md`).

## [0.2.22] - 2026-12-24

### Added
- `/seo-monitor` and `awesome-seo monitor`: alerts for a new noindex, status and canonical changes, URLs dropped from the sitemap, lost Search Console impressions and CrUX field regressions, compared with the last run. Thresholds in the `monitor` block of `awesome-seo.json`; scheduling is documented in `docs/MONITORING.md`, not installed.
- `awesome-seo sample-urls`: for a sitemap larger than the URL cap, a crawl sample that takes URLs from every template group.
- `crawl_fetch_pages` takes `resume: true`: a cut-off run keeps its id and requests only what is left, and ingesting it again adds only what is new. `data.remaining` says how many URLs are left.

### Changed
- The crawler lists up to 50,000 sitemap URLs (a run still fetches at most 10,000), and the commands list the whole sitemap.
- A sitemap list cut short and a truncated Search Console result are now marked in the saved file.

## [0.2.21] - 2026-12-24

### Added
- `awesome-seo auth status|login|logout|setup` for every account and key: Google, Yandex, Bing, PageSpeed, CrUX, the Shopify crawl signature and the crawler settings.
- `auth login google` can set Google up through the gcloud CLI: APIs, service account, key file (or impersonation where keys are forbidden) and the PageSpeed/CrUX API key.
- Google sign-in with your own account (OAuth, `GOOGLE_OAUTH_TOKEN_FILE`) next to the service account. New dependency: `google-auth-library`.
- Yandex sign-in with a device code, with pasted tokens as the fallback.

### Changed
- Missing and expired credentials now name the command that fixes them.

## [0.2.20] - 2026-12-24

### Added
- Several sites in one project: `awesome-seo.json` takes a `sites` list and `--origin` picks one. Snapshot files of another listed site are refused.
- CI on Windows and macOS (Intel) as well as Linux.

### Changed
- The approval hook is a Node script (`validate-approval.mjs`) instead of a shell script, and blocks when the check hangs.

### Fixed
- With two sites in one database, the GEO report of one could drop its crawler access results because the other was checked later.
- No false "readable by others" warning for `.env` on Windows.
- On Windows the crawler could send a request a few milliseconds before the one-second per-host interval ended.

## [0.2.19] - 2026-12-24

### Added
- Query clusters from Search Console and a finding for clusters whose clicks several pages share; anchor texts of much linked pages in the technical report.
- Inbound links: `bing_inbound_links` and, only on request, `crawl_common_crawl_rank` (Common Crawl web graph position).
- Image checks: a new `crawl_check_images` tool asks each image for its size and type, and the technical report lists large, gone and old-format images and alt text that is a file name. Needs a new crawl and `--images`.

## [0.2.18] - 2026-12-24

### Added
- Agent readiness in the access check: `Content-Signal` lines, `llms-full.txt`, Markdown alternates and `/.well-known` files, listed in the GEO report without findings. A URL that does not exist answering 200 is a finding (soft 404). `Claude-SearchBot` and `Claude-User` are now checked in robots.txt.
- Entity checks: Organization and WebSite properties that differ between pages, and the branded-query share. `brandTerms` is a new setting in `awesome-seo.json`.
- Content checks: readability (Flesch for English, Ateşman for Turkish), About and Contact links, Organization `sameAs`, and query intent with a page-type mismatch finding. Readability needs a new crawl; intent mismatch needs Search Console rows with `page` and `query` together.

### Fixed
- Search Console rows with both `page` and `query` are no longer read as page totals.

## [0.2.17] - 2026-12-24

### Added
- `awesome-seo audit --format html`: the same report as one self-contained page, with evidence lists folded and a print layout.
- `/hreflang-audit`, and two hreflang checks: canonical conflicts and several languages without `x-default`.
- `awesome-seo plan --from <audit-data.json> --start <date>`: a 30/60/90-day action plan with fix, check, evidence ids and an empty owner, checked by `audit-validate`. Technical facts in the audit data now carry evidence ids.

### Changed
- Lab and field performance values are in two separate tables.

## [0.2.16] - 2026-12-24

### Added
- README is a short product page. Sample reports regenerate with `pnpm examples`.
- Precision benchmark with results on the demo site and a public sample, next to claude-seo (`docs/BENCHMARK.md`).
- Golden cases for technical checks (canonical, redirects, titles, URLs).
- 23 page checks in the technical audit: short or unreflected title and description, repeated tags, doctype, charset, `lang`, frames, obsolete tags, placeholder text, instructions to AI systems, generic and `http://` links, mixed content, query parameters, double slashes, HTML size and DOM shape. They need a new crawl.

### Fixed
- The URL check no longer reports percent-escapes as uppercase letters. Before, every URL with a Turkish or other non-ASCII slug was listed as "uppercase in path".
- A stray line-number prefix at the start of one demo page.
- A lazy first image is now found on pages without a `<main>` element.

## [0.2.15] - 2026-12-16

### Added
- Local demo site and a keyless smoke test (`examples/demo-site`, `src/demo-site-smoke.test.ts`).
- `ensureSite`: origin commands create the one site row, so a first audit does not need `migrate` then `seed`.
- `/seo-doctor` readiness helper (`doctorReport`) for Node >= 22.18, uv, Chrome, and a writable data directory.
- Missing-data lines name docs/CREDENTIALS.md for Search Console, GA4, Bing, Yandex, PageSpeed, CrUX, and Merchant.
- `awesome-seo doctor` runs the `/seo-doctor` checks and prints an install command per missing tool for Linux, macOS, or Windows.
- `crawl_discover_sitemap` given a site root reads robots.txt `Sitemap:` lines, then `/sitemap.xml`, then same-origin home page links, and says which source it used.
- GitHub Actions CI workflow (`.github/workflows/ci.yml`), `.nvmrc`, and `gitleaks` secret scanning.
- `CONTRIBUTING.md`, `SECURITY.md`, and GitHub issue templates (`bug`, `false-positive`, `feature`).
- Documentation consistency and Node engine checks in `plugin-structure.test.ts`.

### Changed
- `/seo-audit`, `/technical-audit`, `/geo-audit`, `/sitemap-sync` and `/crawl-run` no longer run `migrate` or `seed`. The first command that takes `--origin` creates the site.
- The demo smoke test runs the zero-config path and fails when a finding or fact is missing or unexpected. `examples/demo-site/expected.json` lists them with counts.
- Scrubbed operational property IDs, proposal IDs, and local paths from public docs and test fixtures into gitignored `STATUS.local.md`.
- Aligned `docs/ARCHITECTURE.md` and root `package.json` (`engines.node >=22.18`) with the implemented codebase.

## [0.2.14] - 2026-12-10

### Added
- Template-group analysis in technical audit and per-site `thinContentWords` setting in `awesome-seo.json` (core 0.2.15).
- `audit --json` with `audit-validate` validator and `fixes` fix kit generator.
- Merchant report split between free listings and ad surfaces (`google` MCP 0.2.5).

## [0.2.13] - 2026-12-08

### Fixed
- Stop counting tracking images inside `<noscript>` as page images.
- Report accepted Bing URL submissions as submitted (`bing` MCP 0.2.5).

## [0.2.12] - 2026-12-08

### Changed
- Single-use approval enforcement for write proposals (core 0.2.14; `google`, `bing`, `yandex` 0.2.4).
- Crawler access and transport checks save JSON results directly.

## [0.2.11] - 2026-12-08

### Fixed
- Bing pages outside the date window excluded from reconciliation; missing-data gaps and performance result saving fixed (core 0.2.13, `performance` 0.2.4).
- Score of 100 no longer awarded when scored findings exist.

## [0.2.10] - 2026-12-08

### Fixed
- Repeated search collections, unregistered skills, lazy-image check, lost URL cap, default crawl run selection, and approval checks inside write tools (core 0.2.12, MCP servers 0.2.3).

## [0.2.9] - 2026-12-08

### Added
- Main-content word count, heading order, lazy first image, and links-without-text checks (core 0.2.11).

### Fixed
- False positives on query variants, percent-encoding case, redirected duplicates, and stale sitemap membership.

## [0.2.8] - 2026-12-07

### Added
- Optional crawl signature support for owned Shopify stores in the Python crawler.

## [0.2.7] - 2026-12-06

### Fixed
- `noindex` split by sitemap membership, sitemap coverage in report and score label, crawler title/description lengths, `lastmod` preservation, output language rule, and URL-cap wording (core 0.2.10).

## [0.2.6] - 2026-12-05

### Fixed
- False sitemap alarm in `/site-check` (core 0.2.9).

## [0.2.5] - 2026-12-05

### Added
- `/connections-check`, `awesome-seo.json` project settings, `awesome-seo audit` (`/site-check`, `/site-audit`), `/page-audit`, `/seo-setup`, `/seo-doctor`, `/sitemap-generate`, `render-urls`, `crawl-merge`, `diff`, `gsc-urls`, `performance_crux_history`, and `docs/SCORING.md`.
