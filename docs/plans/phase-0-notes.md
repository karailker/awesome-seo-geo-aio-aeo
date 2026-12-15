# Phase 0 execution notes: Hygiene and trust

Branch: `plan/phase-0`
Baseline (2026-12-12, after `.venv` and `node_modules` repair on `/mnt/d`):
- `corepack pnpm verify`: `packages/core` 381, `mcp-servers/google` 36, `mcp-servers/yandex` 20, `mcp-servers/bing` 10, `mcp-servers/performance` 24, `mcp-servers/crawl` 94 (total 565 passed).
- `corepack pnpm evaluate`: 14 passed, 11 finding categories at precision 1.00 / recall 1.00.

## Items in order

1. **0.1 CI workflow**: add `.nvmrc` (Node 22.x) and `.github/workflows/ci.yml` running on `push` and `pull_request` (`corepack enable`, `pnpm install --frozen-lockfile`, `astral-sh/setup-uv`, pnpm + uv cache, `corepack pnpm verify`, `corepack pnpm evaluate`, upload evaluation output artifact). Update README badge to link to `ci.yml`.
2. **0.2 Secret scanning**: add a `gitleaks` job (action, full history, no new repo dependency) in `.github/workflows/ci.yml` and `.gitleaks.toml` (only if fixture allowlists are needed).
3. **0.3 Scrub operational data**: move live property IDs (`<GA4 property id>`, `<Metrica counter id>`), proposal IDs, chat-secret rotation notes, local file paths (`~/Downloads`, `~/.config`), and live site anecdotes out of `STATUS.md` into gitignored `STATUS.local.md`. Replace real domains/IDs in `docs/` (`ROADMAP.md`, `AGENTS-AND-SKILLS.md`, `CREDENTIALS.md`) and `mcp-servers/bing/src/index.ts` example, and rewrite `example.com` variants in tests/fixtures where tests do not depend on the real host. Keep `.gitignore` updated with `STATUS.local.md`.
4. **0.4 Doc drift**: align `docs/ARCHITECTURE.md` (`seo-orchestrator` not built, `render=true` and P9 Merchant shipped), align root `package.json` `engines.node` (`>=22.18`) with `README.md` and `packages/core`, and extend `packages/core/src/plugin-structure.test.ts` to fail when docs reference nonexistent agents/commands/skills or when Node engine versions disagree.
5. **0.5 Project files**: add `CHANGELOG.md` (Keep a Changelog, backfilled from `v0.2.5`–`v0.2.14` + `Unreleased`), `CONTRIBUTING.md`, `SECURITY.md`, `.github/ISSUE_TEMPLATE/{bug,false-positive,feature}.yml`, and link them from `README.md`.
6. **0.6 Release cadence**: update `scripts/release-check.mjs` so it refuses a release when `CHANGELOG.md` has no entry for the version, and add a unit/script test covering the check.

## Expected files touched

- `.nvmrc`, `.github/workflows/ci.yml`, `.gitleaks.toml` (if needed), `.gitignore`
- `STATUS.md`, `STATUS.local.md` (gitignored), `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, `docs/AGENTS-AND-SKILLS.md`, `docs/CREDENTIALS.md`, `README.md`, `package.json`
- `CHANGELOG.md`, `CONTRIBUTING.md`, `SECURITY.md`, `.github/ISSUE_TEMPLATE/{bug,false-positive,feature}.yml`
- `scripts/release-check.mjs`
- `packages/core/src/plugin-structure.test.ts`, `scripts/` test or `packages/core/src/release-check.test.ts`
- `mcp-servers/*` tests & fixtures scrubbed to `example.com` variants where safe

## Tests to add

- `packages/core/src/plugin-structure.test.ts`: doc agent/command/skill existence check and Node engine consistency check.
- Release check test for `CHANGELOG.md` version enforcement.

## Decisions needed

None in Phase 0. All items (0.1–0.6) proceed directly.
