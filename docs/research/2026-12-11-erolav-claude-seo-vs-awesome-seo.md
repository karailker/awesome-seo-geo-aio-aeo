# erolav.com: claude-seo 2.7.1 full run vs awesome-seo 0.2.14 (2026-12-10/11)

## Runs

| | claude-seo 2.7.1 (b209a09) | awesome-seo 0.2.14 (core 0.2.15) |
|---|---|---|
| Setup | bwrap sandbox, empty HOME, no keys; 24 steps (seo-audit with 13 subagents + 23 standalone skills) | `/site-audit` in ~/erolav-seo with the site's own credentials |
| Crawl | 100 of 573 sitemap URLs (max_pages cap), plus a keyless seo-shopify crawl | all 573 sitemap URLs + 18 GSC URLs + 497 link targets, 0 errors |
| Data sources | crawl, Playwright lab, WebSearch grounding, Common Crawl | crawl, GSC, GA4, Bing, PSI + CrUX, Merchant Center |
| Score | 67/100 health (Technical 84, Content 54, On-page 74, Schema 58, Performance 55, AI readiness 70, Images 55) | Technical 99/100 (crawl checks only) |
| Wall time | ~3.5 h over three usage-limit windows | 24 min |
| Output | `~/erolav-claude-seo/out/erolav.com-audit/` (FULL-AUDIT-REPORT.md, ACTION-PLAN.md, audit-data.json, 22 skill reports, fixes/) | `~/erolav-seo/data/reports/site-audit-erolav.com-20261210T172251Z.md` |

## claude-seo findings checked live (2026-12-11)

| Claim | Check | Result |
|---|---|---|
| Product JSON-LD has invalid GTIN `EROLAVCOM215` | crawl record of /products/jenix-biber-gazi-40ml | confirmed; no `shippingDetails`, no `hasMerchantReturnPolicy` |
| Homepage H1 / Organization name "Erol Kara Av Spor I ErolAv" (capital I for a separator) | live homepage | confirmed: H1 and Organization.name both |
| Product sitemap `lastmod` equals fetch time | sitemap_products fetched 15:45:21Z | confirmed: all 475 entries carry the fetch time |
| Blog guides have 1-3 inlinks | not checked yet | - |
| Homepage 5.9 MB transfer | not checked (HTML alone 765 KB) | - |

## What awesome-seo missed (gap candidates)

1. Invalid identifier values in Product schema (GTIN format/check digit). structured-data-validation checks presence, not validity.
2. Offer completeness for merchant listings: `shippingDetails`, `hasMerchantReturnPolicy` not reported as missing on products.
3. Entity/NAP consistency: brand name variants across H1, Organization schema, contact, footer, policies.
4. Sitemap `lastmod` that tracks fetch time (fetch twice, compare).
5. Inlink distribution by template (blog articles near-orphans while collections get ~98); data exists (`inlinkCount`) but no finding.
6. Page weight and DOM size (lab transfer bytes, DOM element count).
7. Grounding / SERP checks via WebSearch and competitor/cluster gaps (missing category pages for proven demand).
8. Trust/compliance block on regulated products (content judgement; inferred, keep labeled as such).

## What claude-seo missed or got wrong

- Crawled 100 of 573 URLs; site-wide counts are lower bounds (the report says so).
- No GSC, GA4, CrUX, Merchant data: no measured clicks, impressions, AI referrals, field CWV or Merchant disapprovals (78 free-listing disapprovals).
- Did not see the 2026-12-08 fixes in a change report (no earlier baseline).
- Cost: ~3.5 h and three usage-limit stops; 13 parallel subagents exhausted a 5-hour window in 9 minutes.

## awesome-seo bugs from the same day

- Evidence auditor FAIL: report generator omits date windows for Bing page stats, GA4 and CrUX, and does not list missing CrUX INP.
- `diff` marks 570 of 571 pages as content-changed (Shopify page hash noise); needs a normalized content hash.
- `gsc-urls` printed 0 URLs to crawl while the report listed 18 uncrawled GSC URLs.
- `google_merchant_list_product_issues` returns the full result inline even with `output_path` (123K chars, over the client limit).
