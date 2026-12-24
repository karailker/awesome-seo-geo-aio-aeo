# Startup measurements

Project-defined notes for Phase 1 item 1.4. These are not ranking factors.

Measured on 2026-12-12 with Node v24.22.0 and uv 0.12.17. No shared cache was deleted.

| Command | Cache | Time | Exit |
|---|---|---|---|
| `npx --yes --package @karailker/awesome-seo-core@0.2.15 awesome-seo config --init --origin https://example.com` | fresh npm cache | 19.3 s | 0 |
| same command | same cache again | 0.76 s | 0 |
| `npx --yes --package @karailker/awesome-seo-mcp-google@0.2.5` until MCP `initialize` | fresh npm cache | 20.2 s | 0 |
| same Google server | same cache again | 0.75 s | 0 |
| `npx --yes --package @karailker/awesome-seo-mcp-bing@0.2.5` until MCP `initialize` | fresh npm cache | 20.9 s | 0 |
| same Bing server | same cache again | 0.77 s | 0 |
| `uv run --directory mcp-servers/crawl crawl-server --help` | existing project `.venv` | 0.51 s | 0 |

Measured on 2026-12-16 with a new empty npm cache directory (the existing cache was not deleted). Each time is from spawn to the MCP `initialize` answer:

| Command | Cache | Time |
|---|---|---|
| `npx --package @karailker/awesome-seo-mcp-yandex@0.2.4` | new empty cache | 19.7 s |
| same command | same cache again | 0.7 s |
| `npx --package @karailker/awesome-seo-mcp-performance@0.2.4` | new empty cache | 23.8 s |
| same command | same cache again | 0.9 s |

A fully empty uv cache was not timed. The cold starts are the npm download. A warm start is under 1 second.

## node:sqlite

Decided 2026-12-16 by the owner: `better-sqlite3` stays; `node:sqlite` is deferred to Phase 4 at the earliest. The cold start is dominated by the npm download, not SQLite.

`better-sqlite3` stays. Node 22.18 includes `node:sqlite`, which would drop the native build, but Drizzle here is wired to `better-sqlite3`. Switching is a storage change and needs a separate decision. A warm core start is 0.76 s, so the native module is not what makes the first run slow.

Do not treat these timings as a CI gate.

## Parallel collection in `/site-audit` (measured 2026-12-24)

One real site, the built MCP servers called over stdio, 18 independent source calls (3 Search Console, 2 Bing, 2 Yandex Webmaster, 5 PageSpeed, 6 CrUX):

| Run | Wall time | PageSpeed, sum of 5 calls | Failed calls |
|---|---|---|---|
| One after another | 94.4 s | 88.9 s | 0 |
| All at once, uncached URLs | 41.3 s | 154.4 s | 1 PageSpeed |

A third run over the same URLs as the first took 10.8 s, but PageSpeed had cached them, so it is not counted.

Claude Code did not run our MCP calls at the same time when they were requested in one turn (a slow PageSpeed call finished before two fast calls requested after it). The servers declare no `readOnlyHint`; `VERIFY:` whether that annotation makes the client run them concurrently.

The best case saves under one minute of an audit that takes about 27 minutes for 1,270 pages, almost all of it crawling at one request per second. Collection stays sequential.
