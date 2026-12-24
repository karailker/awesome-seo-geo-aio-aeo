# Awesome SEO / GEO / AIO / AEO

[![CI](https://github.com/karailker/awesome-seo-geo-aio-aeo/actions/workflows/ci.yml/badge.svg)](https://github.com/karailker/awesome-seo-geo-aio-aeo/actions/workflows/ci.yml)

An evidence-backed audit of one site at a time (a project can list several). Every finding cites a crawl row or a saved API result. Missing sources stay missing. The technical score is project-defined and is not a ranking factor.

Type these one at a time inside Claude Code, with your own site in the last one:

```text
/plugin marketplace add karailker/awesome-seo-geo-aio-aeo
/plugin install awesome-seo@awesome-seo-marketplace
/site-check https://www.your-site.com
```

The check finds pages through the site's sitemap, or through links on its home page. A site with neither (`example.com` is one) has nothing to audit.

Needs Claude Code 2.1.295 or newer, Node.js 22.18 or newer, and uv. No settings file and no API keys are required for the crawl, the technical score, and the Missing data list. Search Console, GA4, Bing, Yandex, PageSpeed, CrUX, and Merchant Center turn on later: run `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo auth setup` in your own terminal, in your project folder, then restart Claude Code. GA4, Yandex and Merchant Center also need their IDs in `awesome-seo.json` ([`docs/CREDENTIALS.md`](docs/CREDENTIALS.md)).

If something does not work, `/seo-doctor` checks the machine and the project, and `/connections-check` checks the keys. Audits write to `data/` in your project; add `data/` and `.env` to your `.gitignore`.

`/seo-monitor` compares a site with the last check and writes an alert file when something got worse (`docs/MONITORING.md`).

Ran claude-seo already? `/verify-external <audit-data.json>` checks what its findings claim against this plugin's own crawl of your site and says which are confirmed, contradicted or not checkable (`docs/VERIFY-EXTERNAL.md`).

A sample report from the local demo site: [`examples/reports/quick.md`](examples/reports/quick.md).

## Why evidence-first

A finding without a stored observation is not shipped. Counts come from the crawl. Search and analytics numbers come from the account that owns the site. Lab and field performance stay in separate columns. The report says when a source was not connected.

## What one check covers

| | Included |
|---|---|
| Crawl | Sitemap from robots.txt, then `/sitemap.xml`, robots, 1 request/second/host |
| On-page | Titles, canonicals, indexability, links, images, headings |
| AI visibility | AI crawler robots rules, `llms.txt`, JSON-LD syntax |
| Owner data | Search Console, GA4, Bing, Yandex, Merchant Center, when configured |
| Performance | PageSpeed Insights, CrUX, local Lighthouse when Chrome exists |

## Uninstall

1. In your own terminal, in your project folder, remove the keys you added: `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo auth logout <service>` (`auth status` lists them).
2. In Claude Code: `/plugin uninstall awesome-seo@awesome-seo-marketplace`, then `/plugin marketplace remove awesome-seo-marketplace`.
3. Delete `data/` (crawl results and the database), `awesome-seo.json` and `.env` if you no longer need them.

## Security

Writes to search engines need an approved proposal. The hook fails closed. Analytics are aggregates. The crawler sends an identifiable User-Agent and does not bypass robots.txt. Details: `docs/SECURITY-AND-APPROVAL.md` and `SECURITY.md`.

## More

Setup, the CLI, and the repo layout: `docs/DEVELOPMENT.md`. Local precision and recall, in a clone: `corepack pnpm benchmark`. Method and results so far, on the demo site and public pages of three sites, next to claude-seo, with the gaps found: [`docs/BENCHMARK.md`](docs/BENCHMARK.md).
