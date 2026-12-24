# Zero-Config First Run Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A user with Node and uv can run `/site-check <origin>` with no project setup or provider credentials and receive a measured technical score plus a complete actionable Missing data list.

**Architecture:** Keep current TypeScript core, SQLite store, Python crawler, and Markdown-driven Claude command orchestration. First add a local fixture site with a real crawler-to-CLI smoke test and CI contract; then remove first-run DB setup, improve keyless discovery and missing-source guidance, and test doctor checks. Measure package startup independently. Run real `/site-check` manually against the two user-authorized sites, not in CI.

**Tech Stack:** Node.js 22.18+, pnpm 12.16.1, Vitest, Python 3.12+, uv, pytest, existing MCP SDK/crawler/core dependencies. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-12-zero-config-first-run-design.md`; source plan: `docs/plans/2026-12-11-competitive-plan.md`, Phase 1.

## Global Constraints

- Only `packages/core` writes SQLite; crawler writes JSONL snapshots.
- Tests and CI make no external network calls; serve the demo fixture locally.
- No new top-level dependency or architecture/storage-engine change without approval.
- Keep `better-sqlite3`; present `node:sqlite` as a measured option only, do not implement it.
- Missing data must be called missing; never invent provider facts or scores.
- Technical score stays labeled project-defined and never as a search ranking factor.
- Crawler respects robots.txt, 1 request/second/host, identifiable User-Agent, and configurable cap (default 500).
- No credentials in fixture, logs, committed outputs, or CI; smoke test explicitly unsets provider credential variables.
- Live acceptance targets are `https://www.site-b.example` and `https://site-a.example`; respect robots, rate limits and stop on rate limiting.
- Phase 0 execution pattern: branch `plan/phase-1`, one Conventional Commit per item, full verification/evaluation at phase end, update plan/ROADMAP/STATUS/CHANGELOG, push branch and open PR, then stop for review.

## Review Focus

1. Fixture sitemap lists a noindex page; report must flag it as sitemap contradiction, not silently omit it.
2. Robots blocks GPTBot but allows other pages; crawler must obey robots and report the blocked page as unchecked, not as an absent finding.
3. Missing or malformed sitemap, robots without Sitemap directive, and homepage-link fallback must stay same-origin, capped, and robots-compliant.
4. Invalid JSON-LD must produce a syntax finding while report remains valid; one broken page must not suppress other fixture results.
5. Empty provider credentials versus provider call failures must be distinct Missing data entries with actionable setup guidance and no secret values.

---

## File map

- `examples/demo-site/`: static fixture pages, robots.txt, sitemap.xml, and `expected.json`; no real domains or external assets.
- `packages/core/src/demo-site-smoke.test.ts` (or existing `cli.test.ts` if suite conventions require): orchestrates local server, crawler MCP calls, core ingest and report assertions.
- `.github/workflows/ci.yml`: run smoke test with provider env variables unset.
- `packages/core/src/db/store.ts`: single-site `ensureSite` persistence helper.
- `packages/core/src/cli.ts`: initialize a site for origin-based commands; preserve explicit `migrate` and `seed` commands.
- `mcp-servers/crawl/src/crawl_server/server.py` and `sitemap.py`: keyless site sitemap discovery entry point and safe fallbacks, only if current tools cannot express them.
- `mcp-servers/{performance,google,yandex,bing}/src/index.ts`: only adjust keyless/local fallback behavior if existing behavior fails focused tests.
- `commands/{site-check,site-audit,seo-setup,page-audit,seo-doctor}.md`: remove mandatory setup, name missing credential variables/setup docs, correct minimum Node version and doctor contract.
- `packages/core/src/cli.test.ts`, `packages/core/src/plugin-structure.test.ts`: fresh DB, ensureSite, first-run and command-doc checks.
- `commands/seo-doctor.md` plus the smallest existing CLI helper/test location selected after inspection: Node/uv/Chrome/data-dir checks and OS-specific install hints.
- `scripts/benchmark/startup.mjs` and `docs/PERFORMANCE.md`: isolated-cache startup measurements and reproducible results.
- `docs/ROADMAP.md`, `STATUS.md`, `CHANGELOG.md`, and Phase 1 table in `docs/plans/2026-12-11-competitive-plan.md`: phase close only.

## Interfaces

- `ensureSite(store: Store, origin: string, options?: { name?: string; sitemapUrl?: string; urlCap?: number }): string` returns the site ID. Defaults: normalized origin, hostname as name, `<origin>/sitemap.xml`, URL cap 500. Existing matching row keeps stored settings unless an explicit option overrides; matching project config values may be passed by CLI. More than one stored site is not silently selected.
- New crawler tool, if needed: `crawl_discover_site(site_root: string, output_path: string, url_cap: number = 500) -> result`. It tries Sitemap directives from robots.txt in order; if none usable, `<site_root>/sitemap.xml`; if that fails, same-origin links from the home page. It returns the source used plus the normal discovery output. Every URL remains subject to robots and URL-cap rules.
- Demo smoke contract: `examples/demo-site/expected.json` lists expected report finding titles/categories and required Missing data source names; smoke test compares the generated report/data against those values, not free-form full-report snapshots.
- Startup benchmark output: JSON records package/tool, version, cold/warm elapsed milliseconds, process exit/initialize result, Node/uv version, and cache directory state. No environment values other than versions are persisted.

---

### Task 1: Demo site and end-to-end smoke contract (competitive-plan 1.6 first)

**Files:**
- Create: `examples/demo-site/index.html`, `robots.txt`, `sitemap.xml`, `pages/*.html`, `expected.json`.
- Create: `packages/core/src/demo-site-smoke.test.ts` (or extend `cli.test.ts` if test runtime ownership requires it).
- Modify: `.github/workflows/ci.yml`.

**Interfaces:**
- Fixture pages cover: sitemap-listed noindex, duplicate title, missing image alt, broken internal link, invalid JSON-LD, lazy first image, GPTBot blocked in robots.
- Smoke uses an ephemeral local HTTP server and actual crawler MCP server over stdio; then ingests produced sitemap/crawl JSONL with the actual core CLI and runs `awesome-seo audit` against an isolated temporary DB.
- `expected.json` declares expected finding/category and page URL, plus required absent provider names in Missing data.

- [ ] **Step 1: Add fixture assets and expected contract.** Keep HTML/assets self-contained; sitemap includes all intended test pages; robots blocks GPTBot only for the designated path/user-agent rule while allowing the crawler's declared UA.
- [ ] **Step 2: Add smoke test that starts the local server and crawler MCP subprocess.** Unset Google, Bing, Yandex, PSI and CrUX variables. Use temporary DB/data directories. Exercise discovery, fetch, sitemap-ingest, crawl-ingest and audit.
- [ ] **Step 3: Run smoke test and verify it fails only for missing expected behavior.** Run `pnpm -C packages/core exec vitest run src/demo-site-smoke.test.ts`; expected initial failure must identify absent finding/score/Missing data assertion, not server startup.
- [ ] **Step 4: Assert expected contract.** Require audit JSON and Markdown; numeric project-defined technical score; each expected fixture defect/finding; blocked robots URL reported unchecked; each disabled source present under Missing data; no unexpected network request.
- [ ] **Step 5: Wire CI.** Add `pnpm -C packages/core exec vitest run src/demo-site-smoke.test.ts` after dependency install, with provider vars explicitly empty. Do not call live sites or an LLM in GitHub Actions.
- [ ] **Step 6: Run smoke test and commit.** Expected: PASS using only localhost; no credential variables or external HTTP.

### Task 2: Cold/warm startup measurement and SQLite option (competitive-plan 1.4)

**Files:**
- Create: `scripts/benchmark/startup.mjs`.
- Create: `docs/PERFORMANCE.md`.
- Modify: `.github/workflows/ci.yml` only if the benchmark is a non-blocking/manual workflow command; do not make CI depend on npm network timing.

**Interfaces:**
- Benchmark each published package from exact versions stated in `.claude-plugin/plugin.json`/package manifests: core CLI valid `config --init` invocation; each MCP executable via JSON-RPC `initialize` handshake; crawler via `uv run` with a fresh isolated `UV_CACHE_DIR`/environment.
- Core command: create temp project dir and run `awesome-seo config --init --origin https://example.com --file <temp>/awesome-seo.json`.
- MCP command: spawn package binary, send protocol `initialize`, record elapsed until valid initialize result; terminate child after handshake.
- Separate unique temporary npm/uv caches per cold trial; warm trial reuses that trial's cache. Sanitize env to remove all provider credentials and do not delete shared caches.

- [ ] **Step 1: Write measurement script tests with an injected local child process fixture.** Assert cold and warm records include elapsed, versions, success/failure, package name, and no environment values.
- [ ] **Step 2: Run tests to confirm they fail before implementation.** `pnpm -C packages/core exec vitest run scripts/benchmark/startup.test.ts` (move test adjacent to script if package test layout prefers).
- [ ] **Step 3: Implement benchmark runner.** Use Node stdlib `spawn`, `performance.now()`, isolated `mkdtemp` caches, and protocol response timeout. Record failure rather than treating a timeout/help exit as a valid startup time.
- [ ] **Step 4: Measure all five npx packages and `uv run` cold/warm.** Use no user cache deletion. Run one cold and one warm sample per package; include exact commands and Node 22.18+/uv versions in `docs/PERFORMANCE.md`.
- [ ] **Step 5: Present `node:sqlite` option in `docs/PERFORMANCE.md`.** Compare measured package download/startup against native `better-sqlite3` install cost; list built-in module version floor, Drizzle adapter compatibility, removed native build cost, and maintenance/testing costs. Recommendation only; no engine change.
- [ ] **Step 6: Run benchmark tests and commit.** No performance timing threshold is added to CI because network/cache variance makes it unsuitable.

### Task 3: Implicit site creation and no-setup CLI (competitive-plan 1.1, 1.2)

**Files:**
- Modify: `packages/core/src/db/store.ts`, `packages/core/src/db/store.test.ts`.
- Modify: `packages/core/src/cli.ts`, `packages/core/src/cli.test.ts`.
- Modify: `commands/site-check.md`, `commands/site-audit.md`, `commands/seo-setup.md`, `commands/page-audit.md`.

**Interfaces:**
- `ensureSite(store, origin, options)` from File map; only creates a row when absent. `cmdSeed` delegates to it with explicit values; explicit `migrate`/`seed` remain backward-compatible.
- Every origin-based report/ingest CLI path that currently calls `siteIdFor` calls `ensureSite`; validate there is no ambiguous existing multi-site DB. Do not create a site from commands without an origin.

- [ ] **Step 1: Add unit tests for new default site, config-provided sitemap/url-cap/name, and preserving an existing row.** Use temporary SQLite stores.
- [ ] **Step 2: Run focused store test and confirm new cases fail.** `pnpm -C packages/core exec vitest run src/db/store.test.ts`.
- [ ] **Step 3: Implement `ensureSite` and refactor `cmdSeed` to use it.** Keep original seed output shape and explicit values.
- [ ] **Step 4: Add CLI tests for `audit --origin` against a missing DB path without prior migrate/seed, and sitemap/crawl ingestion creating site when given origin.** Assert current migration schema, site row, and report guidance if no crawl exists.
- [ ] **Step 5: Replace origin-based `siteIdFor` failures with `ensureSite`; preserve explicit site lookup errors for commands without an origin.**
- [ ] **Step 6: Remove mandatory migrate/seed steps from four listed commands.** Keep `/seo-setup` as optional config/connection setup; `/site-check` and `/site-audit` initialize DB/site automatically through origin-based CLI calls.
- [ ] **Step 7: Run focused CLI/store tests and commit.** Expected: fresh folder needs no setup command and all explicit migrate/seed tests still pass.

### Task 4: Keyless sitemap discovery and missing-source report (competitive-plan 1.3)

**Files:**
- Modify: `mcp-servers/crawl/src/crawl_server/server.py`, `sitemap.py`, their tests in `mcp-servers/crawl/tests/`.
- Modify: `commands/site-check.md`, `commands/site-audit.md`.
- Modify only as required after inspection: `mcp-servers/performance/src/index.ts`, `src/perf.ts`, `src/perf.test.ts`.
- Modify: `packages/core/src/report/full-audit.ts`/tests only if required to enumerate missing providers precisely.

**Interfaces:**
- `crawl_discover_site(site_root, output_path, url_cap=500)` chooses robots Sitemap directive(s), then `/sitemap.xml`, then same-origin homepage links. Return the discovered source and JSONL path/count.
- `/site-check` calls the new tool only when no project config is present; it still caps crawl at 50.
- Missing credentials are distinct from upstream errors and from an unavailable metric; all are named as missing/failed without secret values. Credential guidance points to `${CLAUDE_PLUGIN_ROOT}/docs/CREDENTIALS.md` and the exact variable.
- PSI keyless behavior: first verify current implementation and upstream client contract. Use local Lighthouse only if Chrome is detected; CrUX stays missing without required key/data. Mark relied-on quotas/endpoints `VERIFY:` in code and `docs/ROADMAP.md`.

- [ ] **Step 1: Add local crawler tests for robots Sitemap directive precedence, fallback to `/sitemap.xml`, fallback to homepage links, same-origin filtering, cap, and robots block.** Use a local fixture HTTP server only.
- [ ] **Step 2: Run focused crawler tests and confirm each new fallback test fails.** `cd mcp-servers/crawl && uv run pytest tests/test_sitemap.py -q` (use actual existing test filename after inspection).
- [ ] **Step 3: Implement `crawl_discover_site` by reusing `Fetcher`, existing sitemap resolver, and output-path safety.** No request may skip robots policy or per-host pacing.
- [ ] **Step 4: Add report tests for no credentials, provider request failures, and no dated period.** Assert complete source labels (GSC, GA4, Bing, Yandex, PSI, CrUX, Merchant as applicable) and non-secret actionable setup path.
- [ ] **Step 5: Exercise PSI without key and local fallback.** If PSI tool currently requires a key and returns failure instead of local Lighthouse when `fallback_local` is true, fix this path and test with injected fake runner; never call Google from tests.
- [ ] **Step 6: Update `/site-check` to discovery order and missing-data wording; keep sample cap 50 and performance fields lab/field separate.**
- [ ] **Step 7: Run focused crawler/core/performance tests and commit.**

### Task 5: Doctor checks and first-run guidance (competitive-plan 1.5)

**Files:**
- Modify: `commands/seo-doctor.md`, `commands/connections-check.md` only if shared wording requires it.
- Create or modify the smallest existing testable helper/CLI module under `packages/core/src/` for prerequisite detection; extend `packages/core/src/cli.ts` and `cli.test.ts` only if a CLI subcommand is needed.
- Modify: `packages/core/src/plugin-structure.test.ts`, `README.md`, `docs/AGENTS-AND-SKILLS.md`.

**Interfaces:**
- Prerequisite status fields: `node` (actual version, required >=22.18), `uv`, `chrome` (`CHROME_PATH` or PATH lookup), `dataDirWritable`, and `installGuidance` keyed by detected OS.
- `seo-doctor` makes no changes and installs nothing. Secret health is delegated to connection health tools, never shown as values.

- [ ] **Step 1: Add unit tests for supported Node, too-old Node, missing uv, missing Chrome, unwritable data path, Linux/macOS/Windows install hints, and unknown OS fallback.** Inject command/env probes; tests do not alter host PATH or network.
- [ ] **Step 2: Run focused tests and confirm they fail before helper exists.**
- [ ] **Step 3: Implement prerequisite detector and wire `/seo-doctor` to report checks with exact install commands.**
- [ ] **Step 4: Correct minimum Node version in doctor docs from 20 to >=22.18; update README and status documentation only where needed.**
- [ ] **Step 5: Run doctor/structure tests and commit.**

### Task 6: Live `/site-check` acceptance on authorized properties

**Files:**
- No live report/crawl files committed. Update only `STATUS.local.md` (gitignored) with concise acceptance record and `STATUS.md` with a public summary that reveals no property IDs or credential paths.

- [ ] **Step 1: Create separate fresh temporary project directories for site-b and site-a.example.** Set DB/data paths locally; explicitly unset all provider credential environment variables before starting Claude Code/plugin tools.
- [ ] **Step 2: Run the actual `/site-check <origin>` sequence on each site.** The command must execute health checks, zero-config discovery, 50-URL sample crawl, access/transport checks, and combined audit. Do not call write tools.
- [ ] **Step 3: On robots restriction or rate limit, stop that site's crawl without retries and record the limitation.** Continue reporting missing/incomplete data without implying full coverage.
- [ ] **Step 4: Record per-site report path only in local ignored notes; summarize whether report completed, score (project-defined), and complete Missing data list.** No credentials, IDs, or raw data in repo.
- [ ] **Step 5: Commit no external crawl data.**

### Task 7: Phase 1 close

**Files:** `docs/plans/2026-12-11-competitive-plan.md`, `docs/ROADMAP.md`, `STATUS.md`, `CHANGELOG.md`, and test totals in `docs/PERFORMANCE.md`.

- [ ] Run `pnpm verify`, `pnpm evaluate`, the demo-site CI smoke, and `claude plugin validate .`.
- [ ] Confirm evaluation output: 11 categories, precision 1.00, recall 1.00; record complete test counts before/after.
- [ ] Mark Phase 1 items complete only where evidence meets each done criterion; list unresolved items/decisions and any live-site limitations.
- [ ] Update roadmap/public status/changelog; run secret scan over current diff.
- [ ] Create one commit for the closeout item; push `plan/phase-1` and open PR against `main` with item list, counts, evaluation output, live acceptance status, open decisions, and manual checks.
- [ ] Stop for owner review; do not start Phase 2.
