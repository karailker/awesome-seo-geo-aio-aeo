# Zero-config first run — Phase 1 design

Date: 2026-12-12
Plan: `docs/plans/2026-12-11-competitive-plan.md`, Phase 1
Branch: `plan/phase-1`

## Intent

A new user with Node and uv can run `/site-check <origin>` without creating `awesome-seo.json`, running `migrate`/`seed`, or providing provider credentials. The check should complete a useful local crawl and produce a report with a project-defined technical score and actionable, explicit Missing data entries. Validate product orchestration on two owner-authorized live sites, site-b and site-a.example, while keeping CI offline and deterministic.

## Goals

- `examples/demo-site/` and `expected.json` first: a reproducible smoke fixture with known defects and expected measurements/findings.
- CI runs a real local crawl-to-report pipeline against that fixture with all provider environment variables unset; checks score, expected outputs, and complete missing-source guidance.
- CLI commands that take an origin can initialize the one-site project from an empty database without an explicit `migrate` or `seed`; explicit commands remain available.
- `/site-check` and first-run commands do not require setup steps, and explain missing credentials with exact setup guidance.
- Measure package startup before considering any architecture change. Present `node:sqlite` trade-offs for an owner decision; do not change SQLite engine in this phase without approval.
- Add the doctor checks described in Phase 1.
- Run actual `/site-check` orchestration against site-b and site-a.example as manual acceptance checks, with credentials unset in fresh temporary project directories. Record rate limits, missing sources, score and Missing data honestly.

## Non-goals / anti-goals

- Do not run network-dependent checks in unit, integration, or CI tests.
- Do not make CI depend on Claude model access, provider credentials, live sites, or nondeterministic LLM text. The live `/site-check` exercise is a separate manual acceptance check.
- Do not replace `better-sqlite3` in this phase. The `node:sqlite` choice is presented, not implemented.
- Do not add dependencies or change storage architecture without approval.
- Do not claim a five-minute result for live sites if rate limiting, Chrome availability, or network delays prevent it.
- Do not store real site data or credentials in committed demo fixtures.

## Approaches considered

1. **Local pipeline only:** serve demo fixture locally, run crawler and core CLI in CI. Deterministic and network-free, but does not exercise Claude's `/site-check` orchestration.
2. **Chosen: local CI gate plus live manual orchestration:** CI runs the deterministic local end-to-end fixture; after implementation, run the real `/site-check` command for both owner-authorized sites from clean temporary project directories with provider variables absent. This covers both reproducible pipeline behavior and command orchestration without making CI credentialed or costly.
3. **Live LLM command in CI:** closest literal `/site-check` test, but requires model auth, incurs cost, depends on external services and site availability, and makes CI nondeterministic. Rejected for CI.

## Design

### Demo fixture and acceptance contract (item 1.6 first)

- `examples/demo-site/` is a minimal static site served by a local HTTP server in CI.
- Include the seven requested conditions: sitemap-listed `noindex`, duplicate title, missing image `alt`, broken internal link, invalid JSON-LD, lazy first/main image, and robots rule blocking GPTBot.
- `examples/demo-site/expected.json` names each expected measured check/finding and its expected page; assert no unexpected finding categories for the fixture.
- Smoke command uses the real crawler's sitemap discovery/fetch behavior and the real core ingest/audit path, not mock report builders. CI sets provider variables empty and uses an isolated temporary project directory/DB.
- Output contract: Markdown report exists, has a numeric technical score labeled project-defined, identifies absent external sources in `Missing data` with setup steps, and includes expected demo findings.

### Zero-config setup (items 1.1–1.3)

- Keep `openStore()` migration behavior and explicit `migrate` command. For commands that accept an origin, centralize `ensureSite(origin)` to create the single-site row on demand, deriving default sitemap and URL cap from current config behavior. Preserve a matching existing site's name, sitemap, and cap; reject ambiguous multiple-site state rather than selecting one silently.
- Update `/site-check`, `/site-audit`, `/seo-setup`, `/page-audit`, and any first-run command instructions to remove mandatory migrate/seed steps while preserving explicit setup commands for users who want them.
- Use the local demo fixture to prove keyless discovery, crawl, ingest, and report. Provider missing-data lines must name the missing source and link to `docs/CREDENTIALS.md`/the exact variable.
- PSI without a key and local Lighthouse behavior must be verified before documenting it. Local Lighthouse remains conditional on Chrome; CrUX requires its key. Mark vendor quotas/endpoints with `VERIFY:` per repository policy.

### Startup measurements and `node:sqlite` decision (item 1.4)

- Measure each of the five published `npx` package starts with separate temporary npm caches and the crawler's `uv run` with a fresh temporary uv cache/environment. Record cold and warm runs, command exit status, Node/uv versions, and elapsed time in `docs/PERFORMANCE.md`.
- Do not clear or alter shared caches. Use unique scratch paths.
- Compare `better-sqlite3` startup/install contribution against package download and other work. Present `node:sqlite` pros, cons, compatibility and measured expected gain for owner decision. No migration until separately approved.
- Current preliminary measurements are not considered a valid set: core `npx --help` was cold 22.34s and warm 1.06s but exits nonzero because CLI has no help command; crawler `uv run` was 0.87s but reused an existing environment; four published MCP package measurements were blocked by auto-mode. Repeat only after approval with an executable valid target and fresh isolated caches.

### Doctor (item 1.5)

- `/seo-doctor` checks the repository's minimum Node version, uv, Chrome/Chromium, and write access to the data directory.
- It prints detected-OS install guidance for failures (Linux, macOS, Windows), without installing or changing anything.
- Unit tests cover each missing prerequisite; no network calls.

### Live command acceptance

- Once the local smoke and implementation are ready, invoke actual `/site-check` against `https://www.site-b.example` and `https://site-a.example` from separate fresh temporary project directories with provider credentials unset.
- Use normal project URL caps, obey robots and crawler rate limits, and stop rather than retrying a rate-limited site. Do not put real live crawl outputs in the repo.
- Record reports/limitations outside the committed fixture, summarize whether command reached a report, technical score, and complete Missing data list. Live check is evidence of orchestration, not a deterministic test or CI gate.

## Expected files

- `examples/demo-site/**`, including `expected.json` and a minimal local fixture server/smoke runner.
- `.github/workflows/ci.yml` for the smoke invocation.
- `packages/core/src/db/store.ts`, `packages/core/src/cli.ts`, `packages/core/src/cli.test.ts` for automatic site creation and fresh-DB behavior.
- Command docs for `/site-check`, `/site-audit`, `/seo-setup`, `/page-audit`, plus any directly required first-run command prerequisites.
- Crawler discovery code/tests only if the demo reveals that the listed fallback order is missing.
- `commands/seo-doctor.md`, doctor implementation/tests, README and `docs/AGENTS-AND-SKILLS.md` for verified prerequisite guidance.
- `docs/PERFORMANCE.md`, `docs/ROADMAP.md`, `STATUS.md`, `CHANGELOG.md` at Phase 1 close.

## Verification

- Before implementation, Phase 1 baseline: `pnpm install --frozen-lockfile`, `pnpm verify`, `pnpm evaluate` all pass (core 384; Google 36; Yandex 20; Bing 10; performance 24; crawler 94; evaluation 14, 11 categories precision/recall 1.00).
- After each item, run focused tests.
- At Phase 1 close, `pnpm verify`, `pnpm evaluate` (11 categories precision 1.00 / recall 1.00), the demo-site CI smoke, and `claude plugin validate .` pass.
- Manual check: actual `/site-check` attempted on both authorized sites with no provider env vars; each report or limitation is recorded.

## Owner decisions

- The live smoke targets are explicitly authorized: site-b and site-a.example.
- The approach is local deterministic CI plus real live manual `/site-check` acceptance.
- `node:sqlite` remains undecided and out of implementation scope until measurements and owner approval.
