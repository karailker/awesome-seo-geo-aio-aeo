# Precision benchmark method

This is the labelling method for Phase 2 item 2.4. `pnpm benchmark` scores the local demo labels in `examples/demo-site/expected.json` against `examples/reports/`. The public runs are the IANA sample and the second round (rfc-editor.org and bulmacalig.com) below.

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

`pnpm benchmark` (`score.mjs --demo`) is looser than file mode: a page label counts when its finding id is in the audit data and its URL appears anywhere in the quick report. It can show a missed label but not a false positive.

`examples/demo-site/expected.json` is the label file for the fixture. The harness may score that fixture on `127.0.0.1` only.

## Rule-based labels from crawl rows

`scripts/benchmark/label-rows.mjs <pages.jsonl>` writes positive and negative labels for three ids from the stored crawl rows: `geo-thin-content` (main-content words under 300), `aio-h1-count` (not exactly one H1) and `aio-heading-skip`. Pages with no static text and no rendering get no label (docs/SCORING.md: unknown, not thin).

These labels apply the same definitions the audit uses. They check that the pipeline and the audit agree. They are not a precision measurement against page truth. A precision claim needs the hand review above.

## Status (Phase 2 item 2.4)

Done on 2026-12-24 for the demo site and the IANA sample, where our precision and recall on every measured id are the same as claude-seo's or higher. The second round found pages our thin-content check misses and claude-seo reports (see below).

## IANA run (public, 19 pages, quick mode)

The pages were crawled on 2026-12-15 (UTC); the technical facts further down come from a second crawl on 2026-12-24.

Files: `docs/benchmark/iana/audit.json` (audit data, with per-URL findings), `docs/benchmark/iana/labels.json` (labels). Score with `node scripts/benchmark/score.mjs docs/benchmark/iana/labels.json docs/benchmark/iana/audit.json`.

| id | true pos | false pos | false neg | precision | recall |
|---|---|---|---|---|---|
| geo-thin-content | 10 | 0 | 0 | 1.00 | 1.00 |
| aio-h1-count | 1 | 0 | 0 | 1.00 | 1.00 |
| aio-heading-skip | 1 | 0 | 0 | 1.00 | 1.00 |

How the labels were checked:

- Each of the 19 pages was downloaded as raw HTML. The crawler's extractor (`extract_page`) was run on those files and gave the same `main_word_count`, `word_count` and heading list as the stored crawl rows.
- `aio-h1-count`: `numbers/allocations` has two `h1` elements in the raw HTML. True positive.
- `aio-heading-skip`: `news` goes from `h1` to `h3`. True positive.
- `geo-thin-content`: a page is thin when its `<main>` text is under 300 words (`main_word_count`). Ten pages are below 300. They are the same ten the tool lists.
- A reader pass (markdown view, no raw HTML) gave word estimates that differ from the measured counts for two pages: `domains/arpa` (est. ~270, measured 334) and `performance` (est. ~230, measured 308). The measured counts are above 300, so both are labelled negative. The estimate is rough and was not used for labels.
- Pages with no static text were not labelled. None were thin or had a heading error.

### claude-seo on the same 19 pages

Tool: [AgriciDaniel/claude-seo](https://github.com/AgriciDaniel/claude-seo), commit `f599db7`, MIT. Only its deterministic checks were run, `scripts/page_checks.py` (`run_checks`) on the same saved HTML, with the pins from its `requirements.txt` for the imports used (beautifulsoup4, requests, lxml, lxml_html_clean, idna, urllib3) in a scratch venv outside this repo. Its full `/seo audit` is an LLM-driven plugin workflow with subagents and is not run here. Its raw output is in `docs/benchmark/iana/claude-seo-checks.json`.

Same labels, same URLs (trailing slash removed on both sides):

| id | claude-seo check | TP | FP | FN | precision | recall |
|---|---|---|---|---|---|---|
| geo-thin-content | `thin-content` | 7 | 0 | 3 | 1.00 | 0.70 |
| aio-h1-count | `multiple-h1` | 1 | 0 | 0 | 1.00 | 1.00 |
| aio-heading-skip | `heading-level-skip` | 1 | 0 | 0 | 1.00 | 1.00 |

The three thin misses are `domains`, `time-zones` and `numbers/registries`. Their main-content counts are 218, 256 and 257. claude-seo flags thin content under 200 words of visible body text (`THIN_CONTENT_MIN_WORDS = 200`). Our label uses 300. This is a threshold difference, not a missed page.

### Full claude-seo audit (hybrid, LLM-judged)

`/seo audit https://www.iana.org` was run through the installed claude-seo plugin, with at most 50 pages, free sources only, and WebSearch denied. This run is not a pure claude-seo result:

- claude-seo's own `crawl_site.py` runtime was not set up, so the crawl used the awesome-seo crawler. Some pages were picked by hand. The counts describe this sample only.
- The category findings are the plugin's LLM judgment, not deterministic checks.

On the three ids, against the same labels:

| id | claude-seo report | Labels | Result on the named URLs |
|---|---|---|---|
| aio-h1-count | `/numbers/allocations/` has two H1s | 1 positive, that URL | TP 1 |
| aio-heading-skip | `/news` goes from H1 to H3 | 1 positive, `/news` | TP 1 |
| geo-thin-content | no page flagged; `/contact` (129 words) and `/about/organization` (216) called "not flagged as thin". Those are whole-page counts; the main content our rule uses is 44 and 131 words | 10 positives | TP 0 of 10 that the report addresses. Its own judgment is that short hub pages suit their purpose. |

The thin result is a product judgment, not a crash: claude-seo reads short navigation pages as fine. Our rule treats main-content under 300 words as thin. Both views are recorded; neither is scored as a bug.

Compared with our tool on the same labels: the same three ids, with 10 of 10 thin pages found by ours and 7 of 10 by claude-seo.

Limits: 19 pages, three ids. The labels apply this project's own rules, so our 1.00 shows that the tool matches `docs/SCORING.md` on this sample; the gap to claude-seo on thin content comes from the two thresholds. These numbers do not show what either tool misses on other issues.

## IANA sample: technical facts per page

Fetched on 2026-12-24 with our crawler (robots.txt, 1 request per second, 19 pages, all 200). `scripts/benchmark/check-rows.py` labels each page with a second HTML parser that follows the same written rules as our crawler and shares no code with it, then records what each tool reported. The labels were also confirmed by reading the raw HTML lines behind them. The rows are in `docs/benchmark/iana/technical-checks.json`.

```bash
node scripts/benchmark/score.mjs --rows docs/benchmark/iana/technical-checks.json
```

| id | positive pages | ours precision / recall | claude-seo precision / recall |
|---|---|---|---|
| technical-canonical-missing | 19 | 1.00 / 1.00 | 1.00 / 1.00 |
| technical-description-missing | 19 | 1.00 / 1.00 | 1.00 / 1.00 |
| technical-og-missing | 19 | 1.00 / 1.00 | 1.00 / 1.00 |
| technical-img-dimensions-missing | 19 | 1.00 / 1.00 | 1.00 / 1.00 |
| technical-lang-missing | 19 | 1.00 / 1.00 | 1.00 / 1.00 |
| technical-title-short | 17 | 1.00 / 1.00 | 1.00 / 1.00 |
| technical-links-http | 4 | 1.00 / 1.00 | 1.00 / 1.00 |
| technical-dom-wide | 4 | 1.00 / 1.00 | 1.00 / 1.00 |
| technical-anchor-generic | 2 | 1.00 / 1.00 | 1.00 / 1.00 |
| technical-links-no-text | 1 | 1.00 / 1.00 | 1.00 / 1.00 |
| technical-html-large | 1 | 1.00 / 1.00 | 1.00 / 1.00 |
| technical-deprecated-tags | 1 | 1.00 / 1.00 | 1.00 / 1.00 |

Some ids are positive on every page, so this sample says little about false positives for them. The `audit.json` next to these rows is from the first run and lists only the facts that existed then.

The first version of this table (2026-12-24, before the page checks were added) showed seven of these ids as missing from our tool. They were added because this run found them.

## Second round: rfc-editor.org and bulmacalig.com (20 pages each)

Measured on 2026-12-24 (UTC). The rules were frozen before the first request: this repository at `30d0a7f` (published core 0.2.25, plugin 0.2.24) and claude-seo at `f599db7`. Nothing was changed after seeing results; the gaps below are reported as found.

Each sample was taken from every template group of the sitemap (`sample-urls --limit 20`) and fetched with our crawler (robots.txt, 1 request per second, all 200). Both tools judged the same stored HTML. An AI agent checked the raw HTML behind the positive labels; no person has labelled these pages. bulmacalig.com is the maintainer's own site, so it is not a neutral sample.

Files per site under `docs/benchmark/<site>/`: `technical-checks.json`, `labels.json`, `audit.json`, `claude-seo-checks.json`.

```bash
node scripts/benchmark/score.mjs --rows docs/benchmark/rfc-editor/technical-checks.json
node scripts/benchmark/score.mjs docs/benchmark/bulmacalig/labels.json docs/benchmark/bulmacalig/audit.json
```

### Technical facts

Ids with no positive page on a site are left out; neither tool reported them there.

| site | id | positive pages | ours precision / recall | claude-seo precision / recall |
|---|---|---|---|---|
| rfc-editor | technical-description-missing | 10 | 1.00 / 1.00 | 1.00 / 1.00 |
| rfc-editor | technical-og-missing | 10 | 1.00 / 1.00 | - / 0.00 |
| rfc-editor | technical-title-short | 5 | 1.00 / 1.00 | 1.00 / 1.00 |
| rfc-editor | technical-links-http | 4 | 1.00 / 1.00 | 1.00 / 1.00 |
| rfc-editor | technical-dom-wide | 3 | 1.00 / 1.00 | 1.00 / 1.00 |
| rfc-editor | technical-img-dimensions-missing | 1 | 1.00 / 1.00 | 1.00 / 1.00 |
| rfc-editor | technical-anchor-generic | 1 | 1.00 / 1.00 | 1.00 / 1.00 |
| bulmacalig | technical-dom-wide | 2 | 1.00 / 1.00 | 1.00 / 1.00 |

The `technical-og-missing` row is a difference in definition, not a miss. The ten pages have `og:title` and `og:image` and no `og:description`. Our rule wants all three; claude-seo asks for the title and the image.

### Thin content and headings

Labels come from `label-rows.mjs`, so they apply this project's rules and our own scores match them by construction.

| site | id | positive pages | ours | claude-seo |
|---|---|---|---|---|
| rfc-editor | aio-heading-skip | 2 | 2 found, 0 false | 2 found, 0 false |
| rfc-editor | geo-thin-content | 6 | 6 found, 0 false | 3 found, 0 false |
| bulmacalig | geo-thin-content | 13 | 13 found, 0 false | 10 found, 3 outside the labels |

No page on either site had zero or several H1 elements.

On rfc-editor.org the three pages claude-seo leaves out come from the thresholds (claude-seo: under 200 words of visible text; ours: under 300 words of main content).

On bulmacalig.com the labels are wrong in our favour. These pages have no `<main>` element, so our rule falls back to the whole-page word count, menus included. Counted again without `nav`, `header`, `footer` and `aside`, six more pages are under 300 words:

| URL path | words with menus (ours) | words without | claude-seo |
|---|---|---|---|
| `/` | 325 | 169 | reports thin |
| `/sozluk/harf-sayisi/3` | 302 | 147 | reports thin |
| `/nasil-oynanir/sayi-dizisi-nasil-cozulur` | 302 | 147 | reports thin |
| `/nasil-oynanir/sarmal-bulmaca-nasil-cozulur` | 390 | 235 | not reported |
| `/nasil-oynanir/bilmece-nasil-cozulur` | 422 | 259 | not reported |
| `/nasil-oynanir/cengel-bulmaca-nasil-cozulur` | 414 | 259 | not reported |

So the "3 outside the labels" for claude-seo are correct reports, and our tool misses six thin pages of 19. This was fixed after the round; the tables above show the frozen version. Reading the same stored HTML with the new rule finds 19 of the 20 pages under 300 words.

## Parity on made-up pages

For each of the 50 check ids in claude-seo's `page_checks.py` there is one defective page, run with and without a `<main>` element, plus a clean page.

```bash
pnpm -r build && node scripts/benchmark/parity.mjs <claude-seo checkout> <python>
```

Result on claude-seo `f599db7`: 94 of 100 runs are reported by both tools, none by claude-seo only, 4 by ours only (`ai-directive-text`, `decorative-images-missing-alt`), and 2 are `url-non-ascii`, which we leave out on purpose: a Turkish slug is valid. claude-seo reports nothing on the clean page. Ours reports `geo-hard-to-read` and `geo-no-sameas`, two content checks added later that have no claude-seo counterpart, so `parity.mjs` currently exits with status 1. These pages were written for this comparison, so the result shows coverage of the listed conditions, not accuracy on real sites.

## Demo site: claude-seo deterministic checks

Same script (`page_checks.py --file`, no network) on the eight pages in `examples/demo-site/pages/`. The demo labels are positive only, so this run scores recall and lists extra findings. It cannot give precision.

| Demo label | Page | claude-seo result |
|---|---|---|
| technical-noindex | noindex.html | hit (`noindex`) |
| technical-viewport-missing | broken-link.html | hit (`missing-viewport`) |
| technical-img-alt-missing | missing-alt.html | hit (`images-missing-alt`) |
| technical-og-missing | noindex.html | hit (`missing-open-graph`) |
| technical-description-missing | noindex.html | hit (`missing-meta-description`) |
| technical-first-image-lazy | lazy-image.html | hit (`first-image-lazy-loaded`) |
| technical-canonical-missing | noindex.html | hit (`missing-canonical`) |
| technical-title-short | noindex.html | hit (`title-too-short`) |
| aeo-jsonld-syntax | invalid-jsonld.html | hit (`invalid-jsonld`) |
| geo-thin-content (8 pages) | all eight pages | hit (`thin-content` on all eight) |
| technical-titles-shared | duplicate-title.html | miss: duplicate titles need a cross-page check, which `page_checks` does not do |
| technical-links-broken, technical-status-problems | not-found.html | not run: the file is not in `pages/`, and `--file` mode cannot fetch it |
| technical-sitemap-not-indexable | noindex.html | not run: a sitemap-level check |
| aio-ai-blocked-GPTBot, aio-llms-txt | site | not run: robots and `llms.txt` checks are outside `page_checks` |
| aeo-missing-recommended | not given per URL | not scored |

Reproduce with one command, after checking out claude-seo at `f599db7` and installing its `requirements.txt`:

```bash
node scripts/benchmark/claude-seo.mjs <claude-seo checkout> <python>
```

Result on the testable page labels: 10 of 11 found (the miss is the cross-page check). Extra findings that are not labelled: `missing-viewport` on every page, `missing-open-graph` and `missing-canonical` on most. These match the HTML.

**Fixture defect, found by this run and fixed.** `examples/demo-site/pages/lazy-image.html` started with the two bytes `1` and a tab, before `<!doctype html>` (since `e7cee71`). claude-seo reported `missing-doctype` and `missing-lang` on that page, correctly for those bytes. After the prefix was removed, neither is reported. Our checks had not noticed it, and the sample reports did not change.

Limits: eight pages, file mode only. A live-server run would also test the status and link checks.

## Rules for a public site

The method is accepted. Every public run follows these rules:

1. Read `robots.txt` with the crawler's own User-Agent. If the fetch fails or the agent is disallowed, skip the site. Do not retry a 429.
2. Keep the existing cap and the 1 request/second/host limit.
3. Hand-label every finding the same way as the demo site. Publish the label file, the finding ids, and the URLs. Do not commit page bodies.
4. Add a column for true issues the other tool found that this one missed. Score those as false negatives. Say so in the table.

## Where the other tool wins

A row in that column is a false negative for this project only after the same hand check. A title that looks bad is not enough.

None open. The IANA run first showed missing `lang` and links to `http://`, and the parity pages showed a lazy first image on a page without `<main>`. All three are now checked.

claude-seo's full `/seo audit` is an LLM-driven review and can raise points that no fixed rule covers. That part is not measured here.
