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
- `noindex` pages are not judged for a missing canonical or for titles and descriptions: they are not shown in results.
- Main-content words are the words inside `<main>`. Without a `<main>` they are the words outside header, navigation, footer and aside.
- `technical-first-image-lazy` (low): the first image inside `<main>` (without a `<main>`, the first one outside header, navigation, footer and aside) has `loading=lazy`. `technical-links-no-text` (information): links with no text, ARIA label, title or image alt.

Page checks (`report/page-checks.ts`), one fact each, counted in pages. All thresholds are project-defined. Pages from an older crawler are not judged, and the report says so.

- Medium: `technical-frames`; `technical-placeholder-text` (lorem ipsum); `technical-mixed-content` (images, scripts, frames, media or stylesheets over http on an https page).
- Low: `technical-duplicate-tags` (title, meta description or canonical more than once); `technical-meta-refresh` (with a URL); `technical-doctype-missing`; `technical-charset-missing` (neither a meta charset nor one in Content-Type); `technical-charset-mismatch`; `technical-lang-missing`; `technical-ai-directive` (text such as "ignore previous instructions"); `technical-links-http`; `technical-html-large` (over 2,000,000 bytes).
- Information, not scored: `technical-title-short` (under 30 characters; not for Chinese, Japanese or Thai); `technical-title-not-reflected` (under 30% of the title's words in the text) and `technical-description-not-reflected` (under 20%), both only with 50 words or more, matching word stems so Turkish suffixes count; `technical-og-url-differs`; `technical-nofollow`; `technical-deprecated-tags`; `technical-anchor-generic` (outside header, navigation, footer and aside; English and Turkish phrases); `technical-url-params` (tracking parameters and expected query variants left out); `technical-url-double-slash`; `technical-dom-deep` (over 32 levels); `technical-dom-wide` (over 60 children).

A URL with non-ASCII letters is not reported: a Turkish slug is valid.

Template groups (since G1, `report/template-groups.ts`): 200 HTML pages that are not redirected and whose canonical does not point elsewhere are grouped by path shape (first path segment, or the first two after a language code; pages with fewer than two segments are not grouped). Groups under 10 pages are listed, not judged. All numbers are project-defined, not ranking factors. A group is flagged when:

- `technical-template-thin` (low): at least 50% of pages with known text have under 100 main-content words, or the number set as `thinContentWords` in `awesome-seo.json` (`signals.main_word_count`, else the page word count; at least 10 pages with known text). Pages with no static text and no rendering are unknown, not thin.
- `technical-template-duplicate` (medium): at least 30% of pages share a content hash with another page of the group (hash of visible text; pages with unknown or empty text are left out).
- `technical-template-titles` (information, not scored; the per-title fact above is scored): fewer than 70% of pages have a title unique within the group.

The count of each fact is the number of pages that meet the condition inside flagged groups. The section also reports share of crawled pages, share of sitemap URLs, median internal inlinks (only when the link graph is judged), and says when the crawl covers under half of a group's sitemap URLs.

Only technical crawl facts are scored. Search, traffic, performance, GEO and AEO findings are not.

## When no score is given

- No HTML page was fetched.
- Any page was crawled without page signals (older crawler).
- More than half of the URLs failed.

When less than half of the sitemap URLs were checked, the score line says it covers the checked pages only and
names the counts (for example "only 1287 of 3433 sitemap URLs were checked").

Checks that could not run (no transport result, uncrawled link targets, no sitemap) subtract nothing, so read the
score together with Missing data. A quick check scores a sample only.

## Hreflang

Judged for pages that list alternates, on crawled targets only: invalid codes, a page that does not list itself, missing return links, alternates that fail or redirect, and canonical conflicts (the page or an alternate names another URL as canonical; a query variant pointing at the page without the query is not counted). A page listing two or more languages without `x-default` is reported at information level, because `x-default` is optional.

## Images

All project-defined. An image is counted once, however many pages show it; tracking pixels (1 by 1 or 0 by 0) are left out. Sizes and types come from one HEAD request per image (`crawl_check_images`, up to `image_cap`, default 100), so images past the cap are unknown and the report says so.

- `technical-img-broken` (medium): the URL answers 404 or 410.
- `technical-img-large` (low): over 200,000 bytes.
- `technical-img-legacy` (information): JPEG, PNG or GIF over 50,000 bytes that no `<picture>` offers as AVIF or WebP. The request accepts AVIF and WebP, so a server that negotiates the format is not reported.
- `technical-img-alt-filename` (information): alt text that is a file name, or a camera or screenshot default. An empty `alt` marks decoration and is not reported.

## Links and query clusters

All project-defined.

- Anchor texts are listed for pages that 3 or more crawled pages link from their content (header, navigation, footer and aside left out). One repeated wording is not reported as a problem.
- Query clusters: words of a query without question and filler words, a final "s" dropped, cut to five letters (enough for Turkish endings). A query joins a cluster when the Jaccard overlap with its first query is at least 0.6.
- `gsc-query-cannibalisation` (inferred): a cluster with at least 10 clicks in which two or more pages each have 20% or more of them. Brand queries are left out.
- Inbound links (Bing Webmaster) and the Common Crawl web graph position are listed, not judged.

## Content and intent

All of these are project-defined and none is a ranking factor.

- Readability: Flesch Reading Ease for pages that declare English, Ateşman for Turkish, on paragraph and list-item text. Not judged under 100 words. A score under 50 is reported (`geo-hard-to-read`, inferred). English syllables are estimated from vowel groups.
- About and Contact: a link on the home page whose path names such a page (`geo-no-about-page`, `geo-no-contact-page`, inferred). `sameAs`: some Organization JSON-LD on the crawled pages has it (`geo-no-sameas`, measured).
- Entity consistency: `name`, `logo`, `telephone`, `address` and `sameAs` of Organization blocks and `name` of WebSite blocks are compared across pages. A missing property is not a difference, and blocks with different `@id` values are separate entities (`geo-entity-conflict`, measured).
- FAQ questions, read from FAQPage JSON-LD: one without a question text or an answer text is incomplete (`aeo-faq-incomplete`, measured); an answer under 5 words is short (`aeo-faq-short-answer`, inferred, not judged for scripts without spaces between words); the same question on 2 or more pages is shared, ignoring case and end punctuation and leaving out redirected URLs and pages whose canonical is another URL (`aeo-faq-shared-question`, measured). The markup is not compared with the visible text. Google shows no FAQ rich result, so none of this is about one.
- Soft 404: one made-up path answering 200 (`geo-soft-404`, medium, measured). Other agent readiness items (Content-Signal, Markdown, `/.well-known`, `llms-full.txt`) are listed in the report and are not findings.
- Branded queries: query rows naming a term from `brandTerms` in `awesome-seo.json` (default: the site name from the origin). Search Console withholds rare queries, so the share is of the rows returned.
- Query intent: keyword lists in `knowledge/intent-*.txt`. A query with the site name is navigational; a query with no listed term has no class. A page's class comes from its schema type, else its first path segment.
- `gsc-intent-mismatch` (inferred): at least 60% of the impressions of a page's top 10 queries are of one class that its page class does not serve, with at least 50 impressions.

## Opportunities

The "Opportunities" section of the SEO audit (`report/opportunities.ts`) ranks the pages and queries to look at first. It compares the site only with itself: no published click-through curve is used, and the number is not a forecast. All constants are project-defined.

`gap = impressions × usual rate - clicks`

- Rows: Search Console page rows with at least 50 impressions and query rows with at least 100, for the audit period. Pages and queries are scored apart. Branded queries are left out of the ranking and of the usual rate; a page row cannot be split by query, so pages keep their branded clicks.
- Usual rate: the median of clicks / impressions over the site's own rows at the same position, rounded to a whole number. A position needs at least 10 rows; below that its rows are not scored.
- Listed when the gap is above 0 and at least `2 × √(impressions × usual rate)`. The square root is the spread to expect from a click count of that size, so 12 missing of 40 is left out and 13 is listed.
- Order: largest gap first. The report shows 10 per list. The finding `gsc-click-gap` (low, inferred) covers all of them and cites the clicks, impressions and position observations of each.
- The members of `gsc-zero-click-pages` and `gsc-striking-distance-queries` without a listed gap follow, ordered by impressions, each with its reason: too few rows at the position, a brand query, or no clear gap.

Limits: average position hides the spread behind it, the median moves when the site changes, and the gap does not say why clicks are missing. If every row at a position does badly, none stands out.

## Action plan

Every fact above information level, ordered by points lost, each with a fix and a way to verify it.

## 30/60/90-day plan

`awesome-seo plan --from <audit-data.json> --start <date>` also includes the GEO and SEO findings. High severity is due in 30 days, medium in 60 and low in 90; information level is left out. Inside a period, the item affecting the most pages comes first. Each item names its evidence ids and has an empty owner. `awesome-seo audit-validate <plan.json> <audit-data.json>` checks that every item is one fact or finding of that audit, and that every open one is planned.
