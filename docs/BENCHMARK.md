# Precision benchmark method

This is the labelling method for Phase 2 item 2.4. `pnpm benchmark` scores the local demo labels in `examples/demo-site/expected.json` against `examples/reports/`. No public site has been crawled for it.

## What is labelled

One row is one finding id on one URL. A site-level finding (for example an AI crawler block) uses the site origin as the URL. Missing-data lines and the technical score are not findings and are not labelled.

## Labels

Open the cited URL, or the stored crawl row for that URL. Do not trust the finding title by itself.

- **True positive:** the page or robots file has the condition that id names.
- **False positive:** the tool emitted that id for that URL, and the condition is absent.
- **False negative:** the condition is in the label file, and the tool did not emit that id for that URL.

`scripts/benchmark/score.mjs` computes, per id:

- precision = true positives / (true positives + false positives)
- recall = true positives / (true positives + false negatives)

A category with no positives and no negatives is omitted, not scored as 1.00.

## Demo site

The demo label file has positive labels only. Every demo label is therefore a true positive, and the demo precision of 1.00 says nothing about false positives. Recall is checked only for the labels that exist.

`scripts/benchmark/score.mjs` matches on the exact (finding id, URL) pair. A finding on one page never counts for a label on another. File mode (`labels.json audit-data.json`) scores per URL. `audit-data.json` lists each finding's `urls`, taken from its evidence observations (page URLs, or the origin for site-level evidence). Technical facts stay site-level (`SITE`).

`examples/demo-site/expected.json` is the label file for the fixture. The harness may score that fixture on `127.0.0.1` only.

## Rule-based labels from crawl rows

`scripts/benchmark/label-rows.mjs <pages.jsonl>` writes positive and negative labels for three ids from the stored crawl rows: `geo-thin-content` (main-content words under 300), `aio-h1-count` (not exactly one H1) and `aio-heading-skip`. Pages with no static text and no rendering get no label (docs/SCORING.md: unknown, not thin).

These labels apply the same definitions the audit uses. They check that the pipeline and the audit agree. They are not a precision measurement against page truth. A precision claim needs the hand review above.

## Status (Phase 2 item 2.4)

Open. Done: per-URL export, per-URL scoring, rule-based labels. Not done: hand review of any public page, the competitor run, and the published precision table.

## Public sites, later

Do not run this on a public site until this method is accepted.

When it is accepted:

1. Read `robots.txt` with the crawler's own User-Agent. If the fetch fails or the agent is disallowed, skip the site. Do not retry a 429.
2. Keep the existing cap and the 1 request/second/host limit.
3. Hand-label every finding the same way as the demo site. Publish the label file, the finding ids, and the URLs. Do not commit page bodies.
4. Add a column for true issues the other tool found that this one missed. Score those as false negatives. Say so in the table.

## Where the other tool wins

A row in that column is a false negative for this project only after the same hand check. A title that looks bad is not enough.
