# Development

Engineering notes moved out of the README. The product page stays short.

Node.js 22.18 or newer, pnpm 12.16.1, and uv.

## Checkout

```bash
git clone https://github.com/karailker/awesome-seo-geo-aio-aeo.git && cd awesome-seo-geo-aio-aeo
corepack pnpm install
(cd mcp-servers/crawl && uv sync)   # first: one TypeScript test runs the crawler
corepack pnpm -r build
corepack pnpm -r test
(cd mcp-servers/crawl && uv run pytest)
```

`pnpm verify` (after `uv sync`) builds, typechecks, and runs the TypeScript and crawler tests. `pnpm evaluate` prints precision and recall on the golden dataset (`docs/EVALUATION.md`). `pnpm examples` regenerates `examples/reports/` from the local demo site. `pnpm release:check` checks versions, npm state, the changelog, and the tag, and prints publish commands without an OTP.

Load a local checkout in Claude Code with `claude --plugin-dir .`.

## CLI

`awesome-seo` lives in `@karailker/awesome-seo-core`. The database defaults to `./data/awesome-seo.sqlite` (`AWESOME_SEO_DB`). Commands that take `--origin` create the site row. `migrate` and `seed` remain for an explicit setup.

| Command | Role |
|---|---|
| `migrate`, `seed` | Schema and a site row |
| `sitemap-ingest`, `crawl-ingest` | JSONL into SQLite |
| `audit` | Combined report, `--mode quick` or `deep`; `--format html` for one printable page |
| `technical-audit`, `geo-audit`, `seo-audit` | One section |
| `plan`, `audit-validate` | 30/60/90-day plan from `audit --json`; check either file |
| `config` | `awesome-seo.json` |
| `auth` | Keys and sign-ins: `status`, `login`, `logout`, `setup` (`docs/CREDENTIALS.md`) |
| `doctor` | Check Node, uv, Chrome and the project folder |
| `approval` | Write proposals |

## Layout

- `packages/core`: the only SQLite writer, reports, approval, CLI.
- `mcp-servers/google`, `yandex`, `bing`, `performance`: TypeScript MCP servers.
- `mcp-servers/crawl`: Python crawler, started with `uv`.
- `.claude-plugin/`, `commands/`, `agents/`, `skills/`, `hooks/`: the Claude Code plugin.
- `examples/demo-site`: fixture with known defects. `examples/reports/`: generated samples.
- `docs/`: design and method.

## Weekly metrics

The owner runs `corepack pnpm metrics` by hand once a week. It needs a signed-in `gh`, prints one row and appends it to `data/metrics.csv` (gitignored). The plugin has no telemetry; the script only reads public numbers from GitHub and npm.

| Column | Meaning |
|---|---|
| `date` | Day of the run (UTC) |
| `stars` | GitHub stars, total |
| `npm_downloads_7d`, `npm_week_end` | Downloads of `@karailker/awesome-seo-core` in the last 7 days npm has data for, and the last of those days. Includes CI and mirrors, so it is not a user count |
| `issues_by_others` | Issues opened so far, open or closed, without the owner, bots and pull requests |
| `benchmark_precision` | True positives / all flagged, over our ids in the recorded IANA sample (`docs/BENCHMARK.md`). It changes only when that sample is recorded again |

A source that fails is written as `missing`, with the reason on stderr. `missing` is not 0.

## Publishing

Packages publish under `@karailker`. From a package directory: `corepack pnpm publish --access public --no-git-checks --otp=<code>`. Do not commit an OTP. Plugin updates go through the marketplace, then a reinstall and a Claude Code restart.
