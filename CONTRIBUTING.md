# Contributing

## Prerequisites

- Node.js >= 22.18 (`corepack enable`)
- [uv](https://docs.astral.sh/uv/) with Python 3.12+

## Setup

```bash
corepack pnpm install --frozen-lockfile
cd mcp-servers/crawl && uv sync && cd ../..
```

## Verification

Run the full build, typecheck, TypeScript tests, and Python crawler tests:

```bash
corepack pnpm verify
```

Run the golden-dataset evaluation (must remain at precision 1.00 and recall 1.00):

```bash
corepack pnpm evaluate
```

Validate the Claude Code plugin manifest:

```bash
claude plugin validate .
```

All unit and integration tests must run offline using recorded fixtures in `tests/fixtures/` or local test servers. Never hit external networks in tests.

## Adding a golden evaluation case

1. Add a page, crawler access result, or Search Console row to `packages/core/tests/evaluation/golden.json` with a `note` explaining why it is a positive or true negative.
2. If a rule must flag it, add its identifier to the matching category under `expected` in the same file.
3. Run `corepack pnpm evaluate` and confirm precision 1.00 and recall 1.00 across all categories. See `docs/EVALUATION.md` for details.

For a false-positive issue, add the failing case before the fix: `docs/EVALUATION.md`, "From a false-positive issue to a golden case".

## Release cadence

Fixes are batched into one release a week, so users take one update instead of several. Before a release, run `corepack pnpm verify`, `corepack pnpm evaluate`, and `node scripts/release-check.mjs`. The release check fails when `CHANGELOG.md` has no entry for the plugin version. When a server's version changes, change it in its `package.json` and in its `server.json`; the release workflow publishes `server.json` to the MCP Registry after npm.
