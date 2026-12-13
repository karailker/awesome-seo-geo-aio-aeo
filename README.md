# Awesome SEO / GEO / AIO / AEO

[![CI](https://github.com/karailker/awesome-seo-geo-aio-aeo/actions/workflows/ci.yml/badge.svg)](https://github.com/karailker/awesome-seo-geo-aio-aeo/actions/workflows/ci.yml)

An evidence-backed audit of one site. Every finding cites a crawl row or a saved API result. Missing sources stay missing. The technical score is project-defined and is not a ranking factor.

```bash
/plugin marketplace add karailker/awesome-seo-geo-aio-aeo
/plugin install awesome-seo --marketplace karailker/awesome-seo-geo-aio-aeo
/site-check https://example.com
```

Needs Claude Code, Node.js 22.18 or newer, and uv. No settings file and no API keys are required for the crawl, the technical score, and the Missing data list. Search Console, GA4, Bing, Yandex, PageSpeed, CrUX, and Merchant Center turn on later from `docs/CREDENTIALS.md`.

The 30-second recording is not in the repo yet. Record `docs/showcase/site-check.tape` with [vhs](https://github.com/charmbracelet/vhs) and commit the GIF here. A sample report from the local demo site: [`examples/reports/quick.md`](examples/reports/quick.md).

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

## Security

Writes to search engines need an approved proposal. The hook fails closed. Analytics are aggregates. The crawler sends an identifiable User-Agent and does not bypass robots.txt. Details: `docs/SECURITY-AND-APPROVAL.md` and `SECURITY.md`.

## More

Setup, the CLI, and the repo layout: `docs/DEVELOPMENT.md`. Local precision and recall: `pnpm benchmark`. Method, still not run on a public site: `docs/BENCHMARK.md`.
