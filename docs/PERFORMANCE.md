# Startup measurements

Project-defined notes for Phase 1 item 1.4. These are not ranking factors.

## What was measured

On 2026-12-12, in this worktree:

| Command | Result |
|---|---|
| `npx --yes --package @karailker/awesome-seo-core@0.2 awesome-seo --help` cold cache | 22.34 s, exit 1 because the CLI has no `--help` command |
| same command, warm cache | 1.06 s, exit 1 for the same reason |
| `uv run --directory mcp-servers/crawl crawl-server --help` | 0.87 s, but it reused an existing `.venv`, so it is not a clean-cache number |

The four published MCP packages were not measured. Auto mode blocked running those published packages from a clean npm cache. No shared cache was deleted.

## node:sqlite

`better-sqlite3` stays. Node 22.18 includes `node:sqlite`, which would remove the native build, but Drizzle in this repo is wired to `better-sqlite3`. Switching engines is a storage change and needs a separate decision. The numbers above do not show that the native module is the cold-start cost; the failed `npx` run spent most of its time downloading the package.

Do not treat these timings as a CI gate. Network and cache state move them.
