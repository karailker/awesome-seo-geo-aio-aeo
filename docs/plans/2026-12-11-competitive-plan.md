# Competitive plan: awesome-seo against claude-seo (2026-12-11)

Source: comparison of `karailker/awesome-seo-geo-aio-aeo` at `0f3d689` with `AgriciDaniel/claude-seo` 2.7.1, plus
`docs/research/2026-12-05-claude-seo-gap-analysis.md`, `2026-12-08-full-test-matrix.md` and
`2026-12-09-claude-seo-gap-plan.md`. On 2026-12-11 all tests passed on a clean clone: core 381, google 36, yandex 20,
bing 10, performance 24, crawl 94.

## Strategy

Do not chase feature parity with 29 skills and 20 agents. Win the niche that claude-seo serves badly:
**an evidence-backed audit that uses the site owner's own data**. That niche means findings that cite observations,
measured precision and recall, cross-checks across GSC, Bing, Yandex, GA4, Metrica, Merchant and CrUX, and writes
that need approval. Close only the gaps that block adoption (first run, visibility, trust) and the gaps that can be
measured without paid services.

Every item keeps the hard rules in `CLAUDE.md`. Each finding needs evidence. Missing data is reported as missing.
Scores are never presented as ranking factors. Limits carry `VERIFY:`. Tests make no network calls. Writes go through
approval. A new top-level dependency needs the owner's approval first.

## Phase overview

| Phase | Goal | Size | Exit gate |
|---|---|---|---|
| 0 | Hygiene and trust (done 2026-12-12) | 2–3 days | CI green on every push; no operational data in the public repo |
| 1 | Zero-config first run (done 2026-12-12, review fixes and close-out 2026-12-16; node:sqlite deferred to Phase 4 or later by owner decision, `better-sqlite3` stays) | 1 week | Fresh machine: install, then `/site-check <url>` gives a report in under 5 minutes with no env vars |
| 2 | Positioning and showcase (done 2026-12-24) | 1 week | README is a product page with a demo, a sample report and a published benchmark |
| 3 | Measurable coverage gaps | 3–4 weeks | G2, G5, G6, G7, G8, G9 and G10-lite shipped, each with golden cases at precision and recall 1.00 |
| 4 | Scale and continuity | 3 weeks | Multi-site, 5,000-URL crawls with resume, scheduled drift checks, Windows CI |
| 5 | Distribution and interop | ongoing | Listed in plugin directories; claude-seo second-opinion mode |

---

## Phase 0: Hygiene and trust (done 2026-12-12)

| ID | Item | Technical detail | Done when |
|---|---|---|---|
| [x] 0.1 | CI workflow | `.github/workflows/ci.yml`. Trigger on push and pull_request. Use the Node version from `.nvmrc` (add one, 22.x), `corepack enable`, `pnpm install --frozen-lockfile`, `astral-sh/setup-uv`, then `corepack pnpm verify` and `corepack pnpm evaluate`. Cache the pnpm store and the uv cache. Upload the evaluation output as an artifact. | The workflow is green on `main`, and the README badge links to it |
| [x] 0.2 | Secret scanning | Add a `gitleaks` job (an action, no repo dependency) over the full history. Add `.gitleaks.toml` with allowlists for fixtures only if needed. | The job is green; any finding is fixed or explained, not muted |
| [x] 0.3 | Scrub operational data | Move the operational parts of `STATUS.md` into a gitignored `STATUS.local.md`: live property ids (GA4 `<GA4 property id>`, Metrica `<Metrica counter id>`), proposal ids, notes about secrets pasted in chat, and local file names under `~/Downloads` and `~/.config`. Keep a public `STATUS.md` with versions, test counts and known gaps. Grep `docs/`, `README.md` and fixtures for the real domains and ids. Replace them in docs. In fixtures, rewrite hosts to `example.com` variants where a test does not depend on the real host, then rerun the tests. | `git grep -nE '<GA4 property id>\|<Metrica counter id>\|client_secret\|Downloads'` returns nothing outside fixtures; the tests pass |
| [x] 0.4 | Doc drift | `docs/ARCHITECTURE.md` describes a `seo-orchestrator` agent as if it runs (`AGENTS-AND-SKILLS.md` says it is not built), lists JS rendering as deferred though `render=true` ships, and lists Merchant as deferred though P9 is done. Root `package.json` says `node >=20`, while the README says 22.18. Fix all of these. Extend `plugin-structure.test.ts` so it fails when a doc names an agent, command or skill that does not exist, and when the Node engine versions disagree. | The structure test covers these cases and passes |
| [x] 0.5 | Project files | `CHANGELOG.md` (Keep a Changelog, backfilled from tags v0.2.5–v0.2.14), `CONTRIBUTING.md` (setup, `pnpm verify`, how to add a golden case), `SECURITY.md` (report channel, write-tool policy), `.github/ISSUE_TEMPLATE/{bug,false-positive,feature}.yml`. A dedicated false-positive template is part of the positioning. | The files exist and the README links them |
| [x] 0.6 | Release cadence | Batch fixes into one weekly release. `scripts/release-check.mjs` refuses a release when `CHANGELOG.md` has no entry for the version. Keep publishing manual with an OTP. | The release check enforces the changelog |

Note: All Phase 0 items (0.1–0.6) implemented locally and verified (`corepack pnpm verify`, `corepack pnpm evaluate`, `gitleaks`). GitHub Actions CI green status on `main` will be verified after PR merge.

## Phase 1: Zero-config first run

Target: a user with Node and uv installs the plugin and runs `/site-check https://any-site.tld`. They get a report
in under 5 minutes, with no `awesome-seo.json`, no `migrate`/`seed` and no keys. Every missing source is listed under
"Missing data" with the exact step to turn it on.

| ID | Item | Technical detail | Done when |
|---|---|---|---|
| [x] 1.1 | Drop the explicit migrate step | `openStore()` in `packages/core/src/db/store.ts` already applies pending migrations on open, so the `migrate` calls in the commands are redundant. Confirm every CLI command opens the database through `openStore()`, keep `migrate` for explicit use, and remove it from the command files (with 1.2). | A CLI test runs a report command against a missing DB path and gets the current schema |
| [x] 1.2 | Implicit site | `ensureSite(origin)` creates the single site row when it is missing. Every CLI command that takes `--origin` calls it. Remove the `migrate`/`seed` steps from `commands/site-check.md`, `site-audit.md`, `seo-setup.md` and `page-audit.md`. | The CLI tests run `audit` on an empty folder with no prior command |
| [x] 1.3 | Keyless path | With no credentials, `/site-check` runs sitemap discovery (from `robots.txt` `Sitemap:` lines, then `/sitemap.xml`, then the home page links), a 50-URL crawl, access, transport, `llms.txt`, structured data, and local Lighthouse when Chrome exists. Check whether PSI works without a key at a low quota, mark it `VERIFY:`, and fall back to local Lighthouse. | A smoke test against a local fixture site with all env vars unset produces a report with a technical score and a full Missing data list |
| 1.4 | Cold-start time | Measure first-run time for each `npx` package and for `uv run`. Options, in order: pin exact versions in `plugin.json` so npx caches hit; have `/seo-setup` prefetch every package; replace `better-sqlite3` (a native build) with the built-in `node:sqlite` (Node 22.5+). **The `node:sqlite` change is an architecture decision: ask first.** | `docs/PERFORMANCE.md` records the timings before and after; cold start is under 60 s on a clean cache |
| [x] 1.5 | Doctor with fixes | `/seo-doctor` checks Node, uv, Chrome and the write permissions of the data folder. For each failure it prints the install command for the detected OS (Linux, macOS, Windows). | The doctor output for each failure is covered by tests |
| [x] 1.6 | Smoke job in CI | `examples/demo-site/` holds a static site with known defects: noindex in the sitemap, a duplicate title, a missing alt, a broken internal link, invalid JSON-LD, a lazy LCP image, and a `robots.txt` that blocks GPTBot. CI serves it with a local HTTP server and runs the CLI pipeline end to end. Expected findings go in `examples/demo-site/expected.json`. | CI fails when any expected finding is missing or an extra one appears |

## Phase 2: Positioning and showcase

| ID | Item | Technical detail | Done when |
|---|---|---|---|
| [x] 2.1 | Name decision. Owner decision 2026-12-16: keep `awesome-seo` for now; no rename | The `awesome-` prefix reads as a link list. Propose 3 names, check npm and GitHub availability, and keep the plugin id stable or provide a migration note. GitHub redirects a renamed repo. **The owner decides.** | Decision recorded in `docs/ARCHITECTURE.md` key decisions |
| [x] 2.2 | README as a product page. Owner decision 2026-12-16: no GIF; the recording script (with its `bypassPermissions` flag) is deleted. A demo recording is part of 5.3 | Above the fold: one sentence on what it is, a 3-step quick start, and a link to a sample report. Then: "Why evidence-first", a capability table, the data sources, security. Move the engineering content to `docs/DEVELOPMENT.md`. | The README fits in 2 screens before the first details block |
| [x] 2.3 | Sample reports | `examples/reports/`: the quick and deep report of the demo site, in Markdown and HTML (after 3.3), plus `audit-data.json`. Generate them with a script so they stay current: `pnpm examples`. | CI regenerates them and fails on a diff |
| [x] 2.4 | Precision benchmark | `docs/BENCHMARK.md` and `scripts/benchmark/`. Run both plugins on the demo site and on N public pages (with permission or within robots). Label every finding true or false positive by hand against `expected.json`, and publish precision and recall per category with the method and the raw data. Be fair: report where claude-seo finds true issues we miss. | The benchmark is reproducible from one command; the README links it |
| [x] 2.5 | Golden dataset growth. Technical cases are scored by count; noscript, prerender and Turkish word counting are crawler tests | Extend `packages/core/tests/evaluation/golden.json` with every false positive found in the live checks (query variants, percent-encoding case, noscript pixels, prerender scripts, Turkish text). | `pnpm evaluate` reports the larger case count at 1.00/1.00 |

## Phase 3: Measurable coverage gaps

Each item ships with fixtures, golden cases, a report section that separates **measured** from **model judgment**, a
`docs/SCORING.md` entry when thresholds are involved, and a live check on two sites recorded in `STATUS.local.md`.

| ID | Item (gap plan id) | Technical detail | Done when |
|---|---|---|---|
| 3.1 | Content and intent (G2) | `packages/core/src/analysis/content.ts`. Readability: Ateşman for Turkish, Flesch Reading Ease for English, selected by `lang` (no new dependency; write the syllable counters, with tests). Thin content from main-content words (exists, reuse). Intent: rule-based classes (informational, transactional, navigational, local) for GSC queries using TR and EN keyword lists in `knowledge/intent-*.txt`. Page type from URL template group and schema type. Flag a mismatch when a page's top queries are mostly one class and its page type serves another. Observable E-E-A-T signals: author byline or `author` in schema, published and modified dates, an About and a Contact page reachable from the home page, Organization `sameAs`. Report them as present or absent, never as a score. | A Turkish and an English fixture pass; golden cases for each new finding |
| 3.2 | Action plan (G5) | `awesome-seo plan --from <audit-data.json> --start <date>`. Builds 30/60/90-day buckets from the finding severity and the number of pages affected. Each item has a finding id, evidence ids, a fix, a verification step and an empty owner. Output in Markdown and JSON with a schema that `audit-validate` checks. | Every plan item traces to a finding id; a validator test covers this |
| 3.3 | HTML report (G8) | `audit --format html`: one self-contained file with inline CSS, no JavaScript dependency, a print stylesheet so that the browser's "Save as PDF" gives a clean PDF, collapsible evidence lists, and the lab and field values in separate tables. PDF and XLSX libraries need approval. | A snapshot test of the HTML; the file opens offline |
| 3.4 | Images (G9) | Crawler: collect image URLs with their `width`, `height`, `loading`, `alt` and `<picture>` sources, outside `<noscript>`. New tool `crawl_check_images` sends HEAD requests (respecting the rate limit and robots) for Content-Length and Content-Type, capped by `image_cap`. Findings: oversized images (threshold in SCORING), legacy formats without a modern alternative, missing dimensions, empty or filename-like alt. | Fixtures include a tracking pixel and a `<picture>` element; golden cases pass |
| 3.5 | Entity grounding (G6) | Compare the Organization and WebSite schema across pages: name, logo, `sameAs`, and address and phone for local sites. Compute the branded-query share from GSC (brand terms from `awesome-seo.json`). Report inconsistencies with the pages as evidence. Mark anything from web search as inferred, with a recheck date. | Fixture with two conflicting Organization blocks |
| 3.6 | Agent readiness (G7) | Add to `crawl_check_access`: the `Content-Signal` lines in robots.txt, a Markdown alternate (`Accept: text/markdown` and `<link rel="alternate" type="text/markdown">`), `/.well-known/` files that are present, and `llms-full.txt`. Label these standards as emerging, with `VERIFY:` on each spec. | Fixture tests for each signal |
| 3.7 | Free link and keyword data (G10-lite) | Internal: anchor text distribution and orphan pages already exist; add anchor-text diversity per target. External: Bing Webmaster inbound links (check the API; `VERIFY:`), and Common Crawl host-graph rank as an optional, slow source. Keywords: cluster GSC queries by token overlap (Jaccard, TR and EN stemming rules without a dependency), and map clusters to pages to find cannibalisation (two or more pages sharing a cluster's clicks). | Cannibalisation fixture; Bing links behind a credential check |
| 3.8 | Hreflang command | `packages/core/src/hreflang.ts` exists. Expose `/hreflang-audit`: reciprocity, `x-default`, language-region codes, canonical conflicts. | Command structure test, fixtures |

## Phase 4: Scale and continuity

| ID | Item | Technical detail | Done when |
|---|---|---|---|
| 4.1 | Multi-site | Every table already has `site_id`. `awesome-seo.json` takes a `sites` array; every CLI command takes `--site <id\|origin>`; the commands ask when there is more than one site. One DB per project folder. Migration of existing single-site DBs. | Two-site fixture: reports never mix data (test on every report builder) |
| 4.2 | Large sites | Raise `MAX_URL_CAP`. Crawl in resumable batches: state in the crawl JSONL, `crawl_fetch_pages --resume <run>`. Run long crawls in the background with progress files. Add stratified sampling by template group, so that a 500-URL sample of a 20,000-URL site covers every template. | 5,000-URL fixture crawl resumes after a kill; the sample covers every group |
| 4.3 | Scheduled monitoring | `/seo-monitor`: runs a quick check, diffs against the last baseline (`diff` exists), and writes an alert file when thresholds in `awesome-seo.json` are crossed (new noindex, status changes, CWV regressions, lost indexed pages). Document a cron and a Claude Code scheduled-task setup. No external notifications without approval. | Diff thresholds covered by tests |
| 4.4 | Parallel subagents (G11) | `/site-audit` runs the crawl, search, traffic and performance agents in parallel; only `core` writes to SQLite, so the agents return files and the command ingests them in order. | Same report as the sequential run on the demo site; wall time recorded |
| 4.5 | GSC OAuth | Today only a service account works. Add the installed-app OAuth flow for Search Console and GA4 with a token file outside the repo (mode 600). This may need `google-auth-library`: **ask first**. | Live check with a personal account |
| 4.6 | Windows | CI matrix `ubuntu-latest`, `windows-latest`, `macos-latest`. Fix path handling in the hook (Bash on Windows) or add a Node hook runner like claude-seo's `run-python-hook.js`. | CI green on all three |

## Phase 5: Distribution and interop

| ID | Item | Detail |
|---|---|---|
| 5.1 | Second-opinion mode | `awesome-seo verify-external --claude-seo <audit-data.json>`: read claude-seo's audit data and check each finding against our crawl evidence (confirmed, contradicted, not checkable). This turns the competitor's users into ours. |
| 5.2 | Directories | Submit to Claude Code plugin directories and marketplaces, awesome lists for Claude Code and SEO, and skills directories. Add topics to the GitHub repo. Sent 2026-12-25: the official MCP Registry, rohitg00/awesome-claude-code-toolkit (PR #1472), karanb192/awesome-claude-skills (PR #1274), UnderleveledBuilder/awesome-seo-geo-skills (issue #62), mcpservers.org. Open: hesreallyhim/awesome-claude-code, where new issues were limited to collaborators on that day. |
| 5.3 | Content | One write-up of the benchmark (English), one in Turkish for TR SEO communities, a 3-minute video on the demo site, and a short recording of `/site-check` for the README (moved from 2.2). Video and recording dropped (owner, 2026-12-25). |
| 5.4 | Feedback loop | Every false-positive issue becomes a golden case before it is fixed. |
| 5.5 | Metrics | Track weekly: stars, npm downloads of `@karailker/awesome-seo-core`, issues opened by people other than the owner, benchmark precision. No telemetry in the plugin. |

## Decisions the owner must make

1. Project name (2.1).
2. `node:sqlite` in place of `better-sqlite3` (1.4).
3. OAuth library for Search Console and GA4 (4.5).
4. PDF and XLSX libraries, if HTML with print CSS is not enough (3.3).
5. Whether the benchmark (2.4) names claude-seo or stays anonymous.

## Out of scope

Paid APIs (DataForSEO, Ahrefs, Semrush, SE Ranking, Profound, Moz), image generation, Maps and Google Business
Profile, prompt-based AI visibility tracking, a hosted dashboard.
