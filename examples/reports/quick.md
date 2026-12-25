# Site audit: http://demo.local

## Scope
- Mode: quick. The results describe a sample of the site, not all of it.
- Crawl run: run-demo
- Search period: none.
- Severities are project-defined and are not Google, Bing, Yandex or AI platform ranking factors. Each item comes from one of the three reports below.

## Technical score
- 75 of 100 for the sampled pages. Project-defined (docs/SCORING.md), from crawl checks only; not a ranking factor.

## Action plan (technical)
1. [medium] 7 page(s) have no viewport meta tag (technical-viewport-missing)
   - Fix: add <meta name="viewport" content="width=device-width, initial-scale=1">
   - Verify: crawl again and check that the count in this section falls
2. [low] 7 page(s) have no meta description (technical-description-missing)
   - Fix: add a meta description
   - Verify: crawl again and check that the count in this section falls
3. [low] 7 page(s) have no canonical (technical-canonical-missing)
   - Fix: add a self-referencing canonical link
   - Verify: crawl again and check that the count in this section falls
4. [high] 1 page(s) are set to noindex and listed in the sitemap (technical-noindex)
   - Fix: remove noindex from pages that should appear in search; keep it where intended
   - Verify: crawl again and check that the count in this section falls
5. [medium] 2 sitemap URL(s) should not be listed (technical-sitemap-not-indexable)
   - Fix: list only 200, indexable, canonical URLs in the sitemap
   - Verify: crawl again and check that the count in this section falls
6. [medium] 1 linked URL(s) return an error (technical-links-broken)
   - Fix: update or remove links to URLs that return an error
   - Verify: crawl again and check that the count in this section falls
7. [medium] 1 URL(s) returned an error status (technical-status-problems)
   - Fix: restore the page, or redirect it to its replacement and fix links to it
   - Verify: crawl again and check that the count in this section falls
8. [low] 1 page(s) have images without alt (technical-img-alt-missing)
   - Fix: add alt text, or alt="" for decorative images
   - Verify: crawl again and check that the count in this section falls
9. [low] 1 page(s) lazy-load the first image of the main content (technical-first-image-lazy)
   - Fix: remove loading=lazy from the image shown first in the main content
   - Verify: crawl again, then measure LCP with a lab run
10. [low] 1 title(s) are shared by more than one URL (technical-titles-shared)
   - Fix: give each page a title that describes it
   - Verify: crawl again and check that the count in this section falls

## Needs attention
- [high] 1 page(s) are set to noindex and listed in the sitemap (technical; counted from crawl rows)
- [medium] 7 page(s) have no viewport meta tag (technical; counted from crawl rows)
- [medium] 2 sitemap URL(s) should not be listed (technical; counted from crawl rows)
- [medium] 1 linked URL(s) return an error (technical; counted from crawl rows)
- [medium] 1 page(s) with invalid JSON-LD (geo; confidence high, measured; 1 observation(s) as evidence)
- [medium] 1 URL(s) returned an error status (technical; counted from crawl rows)
- [medium] AI crawler GPTBot is blocked on 1 of 1 sampled URLs (geo; confidence high, measured; 1 observation(s) as evidence)
- [low] 8 page(s) under 300 words (geo; confidence low, inferred; 8 observation(s) as evidence)
- [low] 7 page(s) have no canonical (technical; counted from crawl rows)
- [low] 7 page(s) have no meta description (technical; counted from crawl rows)
- [low] 1 page(s) have images without alt (technical; counted from crawl rows)
- [low] 1 page(s) lazy-load the first image of the main content (technical; counted from crawl rows)
- [low] 1 page(s) missing recommended schema properties (geo; confidence high, measured; 1 observation(s) as evidence)
- [low] 1 title(s) are shared by more than one URL (technical; counted from crawl rows)
- [low] llms.txt missing or not valid (geo; confidence high, measured; 1 observation(s) as evidence)
- [low] No Organization schema with sameAs on the crawled pages (geo; confidence high, measured; 1 observation(s) as evidence)
- [low] The home page links to no About page (geo; confidence medium, inferred; 1 observation(s) as evidence)
- [low] The home page links to no Contact page (geo; confidence medium, inferred; 1 observation(s) as evidence)
- [info] 8 page(s) lack Open Graph tags (technical; counted from crawl rows)
- [info] 7 page(s) have a short title (technical; counted from crawl rows)

## Missing data
- (technical) Titles and descriptions were not judged on 1 of 8 page(s): they redirect or point their canonical elsewhere.
- (technical) No page was rendered in a browser, so content added only by scripts is not checked.
- (technical) Image sizes, formats and broken images were not checked (no image result given).
- (technical) 1 URL(s) were robots-blocked and not fetched. They are not counted as missing.
- (geo) Readability was not judged on 8 page(s): no Turkish or English language declared, or under 100 words of paragraph text.
- (seo) Search Console, GA4, Bing and Yandex: no period given, so the search part was not built. Turn them on from docs/CREDENTIALS.md (GOOGLE_SERVICE_ACCOUNT_KEY_FILE, the GA4 property, BING_WEBMASTER_API_KEY, and the Yandex token) and pass a start and end date.
- (performance) Performance: no PageSpeed Insights or CrUX result file given, so lab and field values are not part of this report. Set PAGESPEED_API_KEY and CRUX_API_KEY from docs/CREDENTIALS.md. Local Lighthouse runs only when Chrome is installed.
- (merchant) Merchant Center: no result file given, so feed issues are not part of this report. Set GOOGLE_SERVICE_ACCOUNT_KEY_FILE and the Merchant account id from docs/CREDENTIALS.md.
- (changes) Changes: no earlier run given (--diff-from), so nothing is compared.

---

# Technical audit: http://demo.local

## Scope
- Crawl run: run-demo
- Pages rendered in a browser: 0 of 10.
- URLs in the run: 10. Run status: partial (some URLs failed).
- Measured from the crawl. Project-defined checks; not Google ranking factors.

## Counts
- Fetched (no failures): 8, of which HTML pages with status 200: 8, of which not HTML: 0.
- Robots-blocked (not fetched): 1.
- http://demo.local/pages/blocked.html — robots-blocked, not fetched
- Errors (not fetched): 1. By code: NOT_FOUND 1.
- Check: fetched + robots-blocked + errors + not checked = 8 + 1 + 1 + 0 = 10 URLs in the run: matches.

## Status problems
- URLs with an error status: 1.
- http://demo.local/pages/not-found.html — 404 NOT_FOUND [row]

## Redirects
- URLs with one or more redirect hops: 0.
- none

## Canonical
- Missing canonical (200 pages): 7. 1 noindex page(s) are not judged.
- http://demo.local/ — no canonical link [row]
- http://demo.local/pages/broken-link.html — no canonical link [row]
- http://demo.local/pages/duplicate-title-b.html — no canonical link [row]
- http://demo.local/pages/duplicate-title.html — no canonical link [row]
- http://demo.local/pages/invalid-jsonld.html — no canonical link [row]
- http://demo.local/pages/lazy-image.html — no canonical link [row]
- http://demo.local/pages/missing-alt.html — no canonical link [row]
- Canonical differs from the final URL (200 pages): 0.
- none
- Query URLs whose canonical is the same page without the query (expected, not counted above): 0.

## Titles
- Titles and descriptions are judged on 7 of 8 page(s): redirected URLs, URLs whose canonical points elsewhere and noindex pages are left out.
- Missing title (200 pages): 0.
- none
- Titles shared by more than one URL: 1 title(s) on 2 URL(s).
- http://demo.local/pages/duplicate-title-b.html — shared title "Repeated fixture title" [row]
- http://demo.local/pages/duplicate-title.html — shared title "Repeated fixture title" [row]

## Template groups
- Pages are grouped by path shape: the first path segment (or the first two after a language code). Groups need at least 10 pages to be judged. Thresholds are project-defined, not ranking factors: thin = under 100 main-content words (group flagged at 50% of pages), identical content hash (flagged at 30%), unique title (flagged under 70%).
- Grouped: 6 of 8 crawled HTML page(s); 1 have no or one path segment and are not grouped.
- Groups below the minimum of 10 pages (not judged): /pages/* 6.
- No group reached the minimum size, so no template was judged.

## Hreflang
- Pages listing alternates: 0 (0 alternate link(s)). Return links and targets are judged only for crawled pages.
- none

- Invalid hreflang codes: 0.
- none
- Pages not listing themselves: 0.
- none
- Missing return links: 0.
- none
- Alternates that fail or redirect: 0.
- none
- Canonical conflicts: 0.
- none
- Several languages without x-default: 0.
- none

## Sitemap
- Sitemap URLs checked in this run: 10.
- Listed URLs that should not be listed: 2.
- http://demo.local/pages/noindex.html — noindex [row]
- http://demo.local/pages/not-found.html — status 404 [row]
- lastmod in the future: 0.
- none

## Structured data types
- Types Google no longer shows as a rich result. The markup is valid and may serve other consumers.
- Pages with such a type: 0.
- none

## Page checks
- 23 document, link and address checks ran (docs/SCORING.md). Only those with a result are listed.
- Titles under 30 characters: 7.
- http://demo.local/ — 14 characters: "Demo site home" [row]
- http://demo.local/pages/broken-link.html — 20 characters: "Broken internal link" [row]
- http://demo.local/pages/duplicate-title-b.html — 22 characters: "Repeated fixture title" [row]
- http://demo.local/pages/duplicate-title.html — 22 characters: "Repeated fixture title" [row]
- http://demo.local/pages/invalid-jsonld.html — 15 characters: "Invalid JSON-LD" [row]
- http://demo.local/pages/lazy-image.html — 16 characters: "Lazy first image" [row]
- http://demo.local/pages/missing-alt.html — 17 characters: "Missing image alt" [row]

## Headings
- 200 pages with no h1: 0.
- none

## Indexability
- 200 pages with noindex that the sitemap lists: 1.
- http://demo.local/pages/noindex.html — meta robots "noindex" [row]
- 200 pages with noindex found only through links or Search Console (often intended): 0.
- none

## On-page signals
- Judged on 8 of 8 HTML page(s). Length and URL limits are project-defined.
- No viewport meta tag: 7.
- http://demo.local/pages/broken-link.html — no viewport meta tag [row]
- http://demo.local/pages/duplicate-title-b.html — no viewport meta tag [row]
- http://demo.local/pages/duplicate-title.html — no viewport meta tag [row]
- http://demo.local/pages/invalid-jsonld.html — no viewport meta tag [row]
- http://demo.local/pages/lazy-image.html — no viewport meta tag [row]
- http://demo.local/pages/missing-alt.html — no viewport meta tag [row]
- http://demo.local/pages/noindex.html — no viewport meta tag [row]
- Missing Open Graph tags: 8.
- http://demo.local/ — missing og:title, og:description, og:image [row]
- http://demo.local/pages/broken-link.html — missing og:title, og:description, og:image [row]
- http://demo.local/pages/duplicate-title-b.html — missing og:title, og:description, og:image [row]
- http://demo.local/pages/duplicate-title.html — missing og:title, og:description, og:image [row]
- http://demo.local/pages/invalid-jsonld.html — missing og:title, og:description, og:image [row]
- http://demo.local/pages/lazy-image.html — missing og:title, og:description, og:image [row]
- http://demo.local/pages/missing-alt.html — missing og:title, og:description, og:image [row]
- http://demo.local/pages/noindex.html — missing og:title, og:description, og:image [row]
- Images without alt: 1.
- http://demo.local/pages/missing-alt.html — 1 of 1 image(s) have no alt attribute [row]
- Images without width or height: 0.
- none
- No meta description: 7.
- http://demo.local/ — no meta description [row]
- http://demo.local/pages/broken-link.html — no meta description [row]
- http://demo.local/pages/duplicate-title-b.html — no meta description [row]
- http://demo.local/pages/duplicate-title.html — no meta description [row]
- http://demo.local/pages/invalid-jsonld.html — no meta description [row]
- http://demo.local/pages/lazy-image.html — no meta description [row]
- http://demo.local/pages/missing-alt.html — no meta description [row]
- Meta description over 160 characters: 0.
- none
- Title over 60 characters: 0.
- none
- URL hygiene: 0.
- none
- First image in the main content is lazy-loaded: 1.
- http://demo.local/pages/lazy-image.html — the first image in the main content has loading=lazy [row]
- Links without text: 0.
- none

## Images
- Sizes and formats: not checked.
- Images over 200,000 bytes: 0.
- none
- JPEG, PNG or GIF over 50,000 bytes with no AVIF or WebP: 0.
- none
- Image URLs that answer 404 or 410: 0.
- none
- Alt text that is a file name: 0.
- none

## Internal links
- Links read from 8 page(s).
- Linked URLs that return an error: 1.
- http://demo.local/pages/not-found.html — 404, linked from http://demo.local/pages/broken-link.html [row]
- Pages linked from content on 3 or more pages: 0, of which with a single anchor text: 0.
- Orphan pages: 0.
- none
- Pages more than 3 clicks from the home page (project-defined): 0.
- none

## Inbound links
- Partial views of the web: a link missing here can still exist.
- Bing inbound links: not checked.
- Common Crawl rank: not checked (opt-in).

## Transport and security
- not checked (no transport result given).

## Raw and rendered HTML
- Compared on 0 rendered page(s).
- Pages where JavaScript changes what is seen: 0.
- none

## Coverage
- Search Console pages not in this crawl run: not checked (no Search Console file given).

## Missing data
- Titles and descriptions were not judged on 1 of 8 page(s): they redirect or point their canonical elsewhere.
- No page was rendered in a browser, so content added only by scripts is not checked.
- Image sizes, formats and broken images were not checked (no image result given).
- 1 URL(s) were robots-blocked and not fetched. They are not counted as missing.

---

# GEO / AIO / AEO audit: http://demo.local

## Scope
- Site: http://demo.local
- Crawl run: run-demo (10 URL(s), status partial, started 2026-12-12T00:00:00.000Z)
- Measured: direct presence and counts from crawl records and the access check. Inferred: findings that use a project threshold, labeled as such.
- Not included: prompt-based AI answer testing (out of scope for v1, docs/ARCHITECTURE.md D6).

## Measured
- Pages with a crawl record: 10
- Pages with structured data (any type): 1
- Pages with FAQPage markup: 0
- Pages with exactly one H1: 8
- robots.txt readable: yes. llms.txt valid: no.

## Trust signals and readability
- About page linked from the home page: absent.
- Contact page linked from the home page: absent.
- Organization schema with sameAs: absent.
- Pages with a readability score: 0.
- Organization and WebSite properties that differ between pages: 0.

## Findings
### 8 page(s) under 300 words
- Severity: low. Confidence: low. Basis: inferred. Affected: 8.
- Word count is a proxy for citable content depth. Project threshold; the count itself is measured.
- Evidence: 8 observation(s), first: evidence-1, evidence-2, evidence-3.

### AI crawler GPTBot is blocked on 1 of 1 sampled URLs
- Severity: medium. Confidence: high. Basis: measured. Affected: 1.
- robots.txt disallows this user agent for the sampled URLs. Measured from the access check.
- Evidence: 1 observation(s), first: evidence-4.

### llms.txt missing or not valid
- Severity: low. Confidence: high. Basis: measured. Affected: 1.
- The file is absent or its first non-empty line is not an H1 title. Measured.
- Evidence: 1 observation(s), first: evidence-5.

### 1 page(s) with invalid JSON-LD
- Severity: medium. Confidence: high. Basis: measured. Affected: 1.
- A JSON-LD block is not valid JSON. This is a syntax error, separate from missing recommended properties. Measured.
- Evidence: 1 observation(s), first: evidence-6.

### 1 page(s) missing recommended schema properties
- Severity: low. Confidence: high. Basis: measured. Affected: 1.
- Recommended properties for the detected types are absent (list in RECOMMENDED). Missing properties, not errors. Measured.
- Evidence: 1 observation(s), first: evidence-7.

### The home page links to no About page
- Severity: low. Confidence: medium. Basis: inferred. Affected: 1.
- No link on the home page has a path naming an About page (about, hakkimizda and similar). A page under another name is not recognised.
- Evidence: 1 observation(s), first: evidence-8.

### The home page links to no Contact page
- Severity: low. Confidence: medium. Basis: inferred. Affected: 1.
- No link on the home page has a path naming a Contact page (contact, iletisim and similar). A page under another name is not recognised.
- Evidence: 1 observation(s), first: evidence-9.

### No Organization schema with sameAs on the crawled pages
- Severity: low. Confidence: high. Basis: measured. Affected: 1.
- sameAs links an organisation to its profiles elsewhere. Presence check on the crawled pages only.
- Evidence: 1 observation(s), first: evidence-10.

## Structured data validation
Syntax errors (JSON-LD does not parse):
- http://demo.local/pages/invalid-jsonld.html

Missing recommended properties (valid JSON, property absent):
- http://demo.local/pages/invalid-jsonld.html

## Crawler access (AI user agents)
robots.txt: readable.
- GPTBot: blocked 1 of 1; e.g. http://demo.local/
- ChatGPT-User: blocked 0 of 1
- OAI-SearchBot: blocked 0 of 1
- ClaudeBot: blocked 0 of 1
- Claude-SearchBot: blocked 0 of 1
- Claude-User: blocked 0 of 1
- anthropic-ai: blocked 0 of 1
- PerplexityBot: blocked 0 of 1
- Google-Extended: blocked 0 of 1
- CCBot: blocked 0 of 1
- Applebot-Extended: blocked 0 of 1
- Bytespider: blocked 0 of 1

## Agent readiness (emerging conventions)
- These are young or proposed conventions. None is required and none is a ranking factor.
- A URL that does not exist answers with status 404.
- Content-Signal lines in robots.txt: none.
- llms-full.txt: not found.
- Markdown on request (Accept: text/markdown): not served.
- Markdown alternate linked from the home page: none.
- /.well-known files found: none.

## Answer coverage (AEO)
- Pages with FAQPage markup: 0 of 10.
- Google Search no longer shows FAQ rich results (since May 2026). This count describes the markup only.
- FAQ questions: none to judge, no page has FAQPage markup in JSON-LD.
- Question-form Search Console queries: see the Search Console report (not joined in this version).

## Evidence check
- Candidate findings: 8. Kept: 8. Dropped: 0.

## Missing data
- Readability was not judged on 8 page(s): no Turkish or English language declared, or under 100 words of paragraph text.

## Limitations
- Thresholds are project-defined. They are not Google or AI platform ranking factors.
- Author and date signals are read from JSON-LD only. Microdata and visible bylines are not checked.
- Prompt-based AI visibility is out of scope for v1.
- Search queries are not matched to pages. FAQ questions are read from JSON-LD and not compared with the visible text.

