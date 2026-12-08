# Technical score

Project-defined. It is not a ranking factor of Google, Bing, Yandex or any AI platform, and two sites are not
comparable by it. Code: `packages/core/src/scoring.ts`.

## Formula

`score = max(0, round(100 - Σ weight × min(1, count / pages)))`

- `pages`: HTML pages of the audited run(s) that answered 200.
- `count`: the count of one technical-audit fact (pages, URLs or items, as its title says).
- Weights: high 25, medium 10, low 4, information 0.

A score of 100 is given only when no fact above information level exists; otherwise it is at most 99.

The score is proportional by design: one high finding on a few pages costs few points, the same finding on every page costs the full weight.

`noindex` is split by where the page was found. A noindex page that the sitemap lists contradicts itself (`technical-noindex`, high). A noindex page found only through links or Search Console is often intended, such as login or account pages (`technical-noindex-other`, information, not scored).

What counts as a problem (since core 0.2.11):

- Canonical and final URL are compared ignoring the case of percent-escapes.
- A query URL such as `?variant=` whose canonical is the same page without the query is expected and not counted. Pagination (`?page=`) is still counted.
- Titles and descriptions (shared, long, missing description) are judged once per page: redirected URLs and URLs whose canonical points elsewhere are left out.
- `technical-first-image-lazy` (low): the first image inside `<main>` has `loading=lazy`. `technical-links-no-text` (information): links with no text, ARIA label, title or image alt.

Only technical crawl facts are scored. Search, traffic, performance, GEO and AEO findings are not.

## When no score is given

- No HTML page was fetched.
- Any page was crawled without page signals (older crawler).
- More than half of the URLs failed.

When less than half of the sitemap URLs were checked, the score line says it covers the checked pages only and
names the counts (for example "only 1287 of 3433 sitemap URLs were checked").

Checks that could not run (no transport result, uncrawled link targets, no sitemap) subtract nothing, so read the
score together with Missing data. A quick check scores a sample only.

## Action plan

Every fact above information level, ordered by points lost, each with a fix and a way to verify it.
