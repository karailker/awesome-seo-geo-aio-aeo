# Parity plan with claude-seo

Date: 2026-12-05. Status: **approved 2026-12-05**: phase M is out of scope; PDF and Excel dependencies are allowed in phase J (names to be proposed first); phase A starts before the pending release. Gaps and method: `2026-12-05-claude-seo-gap-analysis.md`.

Goal: every capability of claude-seo (commit `b209a09`) available here, under this project's rules (evidence for every
finding, approval for every write, secrets never stored, no network in tests, project scores labeled as such).

Approach: write our own implementation. Their code is MIT; any copied part keeps their copyright notice.

## Phases

Each phase ends with tests, evaluation, documentation and a commit.

| Phase | Capabilities (their command) | Needs |
|---|---|---|
| A | noindex, viewport, social tags, images, title and description checks, URL hygiene (`page`, `images`, `technical`) | Crawl record fields, migration |
| B | Internal link graph: orphans, depth, broken links, link-following crawl (`technical`, `audit`) | Migration |
| C | Transport and security headers, raw versus rendered comparison (`technical`) | Nothing new |
| D | hreflang validation and generation, sitemap validation and generation, schema validation, deprecated types and generation (`hreflang`, `sitemap`, `schema`) | Nothing new |
| E | Drift baselines and history, CrUX history, LCP subparts, multi-page Lighthouse (`drift`, `google`, `unlighthouse`) | Endpoints `VERIFY:` |
| F | Score, action plan, single-page command, setup and doctor (`audit`, `page`, `setup`, `doctor`) | `docs/SCORING.md` |
| G | Content and E-E-A-T, citability, agent readiness, e-commerce on-page (`content`, `geo`, `agentic`, `ecommerce`) | Model judgment labeled apart from measurements |
| H | IndexNow submission (`bing`) | Approval gate |
| I | Planning skills: content brief, plan, programmatic, competitor pages, SXO, prompt library (`content-brief`, `plan`, `programmatic`, `competitor-pages`, `sxo`, `flow`) | Skills only; the prompt library is CC BY 4.0 and needs attribution |
| J | HTML, PDF and Excel reports (`google report`) | New dependencies for PDF and Excel |
| K | Local and maps, backlinks (free sources), keyword discovery, SERP clustering (`local`, `maps`, `backlinks`, `cluster`) | New external APIs; limits `VERIFY:` |
| L | Matomo, PostHog, Shopify signed crawl | A server or account to test against |
| M | DataForSEO, Ahrefs, SE Ranking, Profound, Firecrawl, image generation | Paid or metered keys |

Progress: phase A done 2026-12-05 (checked on 3 live pages of site-b.example; no noindex page seen there, so the
noindex path is verified by tests only). Not included: golden dataset entries, because these are technical-report facts,
not findings.
Phase B done 2026-12-05: broken links, orphans, depth, `link-urls` (one link-following pass, not a recursive
crawler). On site-b.example 41 crawled pages pointed to 3373 uncrawled targets, so orphans and depth were not
judged there; those two paths are verified by tests only.
Phase C done 2026-12-05: `crawl_check_transport` and raw versus rendered comparison (rendered pages only).
Checked live on the home pages of site-b.example and site-a.example.
Phase D done 2026-12-05: hreflang and sitemap checks, `/sitemap-generate`, `/schema-generate`, retired rich-result
types. hreflang in HTTP headers or in the sitemap file is not read (HTML link tags only). Verified by tests only.
Phase E done 2026-12-05: `diff --list` and more diff fields, `performance_crux_history` with LCP image subparts.
Multi-page lab runs use the existing tool in a loop; no separate runner. CrUX History confirmed with a live call for https://web.dev; the diff additions are verified by tests only.
Phase F done 2026-12-05: `docs/SCORING.md`, action plan in `awesome-seo audit`, `/page-audit`, `/seo-setup`,
`/seo-doctor`. The new commands have not been run inside Claude Code.

## Rule for "done"

A capability that cannot be tested live (no key, account or property) ships only if labeled "not verified live".

## Risks

Size: many releases, not one. External APIs change: each endpoint and quota is `VERIFY:`. False positives: new checks
are compared on two real sites before release.
