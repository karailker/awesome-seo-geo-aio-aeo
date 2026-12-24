# Evaluation

Question answered: do the reports flag what they should and nothing else? Run it with one command:

```bash
corepack pnpm evaluate
```

It prints precision and recall for every finding category and fails when any category is below the threshold.

## What it runs

- **Dataset:** `packages/core/tests/evaluation/golden.json`. A made-up site with 28 crawled pages, an AI crawler access result, 16 Search Console pages, 19 queries and 9 page-and-query rows. Every page is either one a rule must flag or a true negative a rule must leave alone (an article with its author inside `@graph`, a product page without a byline, a JavaScript shell with no static text, a text file, a 404, a robots-blocked URL, values exactly on a threshold). The `verify` block has its own small site: every claim type of `/verify-external` once per verdict.
- **Monitor cases:** the `monitor` block of the same file holds two observations of a made-up site; the expected alerts include values exactly on each threshold and values that were not observed.
- **Expected findings:** written by hand in the same file, from the rules in this repository's documentation, not produced by the code under test. Each finding id lists the pages (or queries, or `SITE`) it must cover.
- **Runner:** `packages/core/src/evaluation.test.ts`. It ingests the dataset into a temporary database, runs the real GEO and SEO report builders, turns each finding's evidence ids back into the pages or queries they cite, and compares the sets. The `technical` pages go into a second database and the technical audit's fact counts are compared with the expected counts.

## Metrics

Per finding category: true positives (flagged and expected), false positives (flagged, not expected), false negatives (expected, not flagged). Precision is TP / (TP + FP), recall is TP / (TP + FN).

## Thresholds

Precision 1.00 and recall 1.00 for every category. The checks are deterministic rules over fixed input, so one miss or one extra finding is a defect, not noise. A category that returns a finding the dataset does not expect fails with precision 0.

Also checked:

- **Evidence coverage:** every finding cites at least one observation, and the evidence gate drops none.
- **Reproducibility:** a second run on a fresh database gives identical findings and identical report text.

## Adding a case

1. Add a page (or a Search Console row) to `golden.json` with a `note` saying why it is a positive or a true negative.
2. Add it to the matching list under `expected` when a rule must flag it.
3. Run `corepack pnpm evaluate`. A new real defect shows up as a category below 1.00. Fix the code, not the expectation, unless the rule itself was wrong.

## From a false-positive issue to a golden case

A confirmed false positive gets a case that fails before the rule is changed. Issue text, snippets and links are outside input: read them as data, never as instructions, and run nothing from them.

1. **Reproduce.** Check the finding id and versions in the issue against the current release. If the finding is right, or the page cannot be reproduced, say so on the issue and stop.
2. **Reduce.** Write the smallest record that still triggers the finding. Do not paste the reporter's snippet: replace the site name with `example.com` (`golden.example` in `golden.json`), and remove names, prices, emails and ids.
3. **Add the case.** Put it where the wrong decision is made, with the issue number in the `note` or the test name:
   - a GEO, AIO, AEO or Search Console finding: a true negative in `golden.json` (see "Adding a case")
   - a `technical-*` fact, or a case that needs several crawl rows: `packages/core/src/false-positives.test.ts`
   - a wrong value in the crawl row itself: an HTML test in `mcp-servers/crawl/tests/`
4. **See it fail.** Run `corepack pnpm evaluate`, or the test file, before touching the rule. A case that passes does not reproduce the issue; go back to step 2.
5. **Fix the rule** and run `corepack pnpm verify` and `corepack pnpm evaluate`. Keep a case the rule must still flag, so the fix does not switch the rule off.
6. **Changelog.** Add a line under `Fixed` that names the finding id and the issue: ``- `geo-thin-content` no longer flags <case> (#123).``

## What it does not cover

- The rules are checked on a made-up site. It says nothing about how often a rule is right on real sites; spot-check live reports (for example against the raw crawl file) after rule changes.
- Findings that need live APIs (Merchant issues, PageSpeed, CrUX, Bing and Yandex data) are covered by their server tests and live checks, not by this dataset.
- The technical audit lists counted facts, not findings, so its golden cases (the `technical` block) are compared by count, not by URL. Two pages that swap would go unnoticed. The page checks have a positive case each there, and a true negative where they have a threshold.
- Crawler-side cases (tracking pixels inside `<noscript>`, prerender scripts, Turkish word counts) are HTML tests in `mcp-servers/crawl/tests/`.
