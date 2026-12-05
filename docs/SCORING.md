# Technical score

Project-defined. It is not a ranking factor of Google, Bing, Yandex or any AI platform, and two sites are not
comparable by it. Code: `packages/core/src/scoring.ts`.

## Formula

`score = max(0, round(100 - Σ weight × min(1, count / pages)))`

- `pages`: HTML pages of the audited run(s) that answered 200.
- `count`: the count of one technical-audit fact (pages, URLs or items, as its title says).
- Weights: high 25, medium 10, low 4, information 0.

Only technical crawl facts are scored. Search, traffic, performance, GEO and AEO findings are not.

## When no score is given

- No HTML page was fetched.
- Any page was crawled without page signals (older crawler).
- More than half of the URLs failed.

Checks that could not run (no transport result, uncrawled link targets, no sitemap) subtract nothing, so read the
score together with Missing data. A quick check scores a sample only.

## Action plan

Every fact above information level, ordered by points lost, each with a fix and a way to verify it.
