---
name: entity-consistency
description: Whether the Organization and WebSite JSON-LD of a site gives the same name, logo, phone, address and sameAs on every crawled page. Use for GEO audits when the business or brand is described differently from page to page.
---

## Purpose
Show where a site's own markup describes the same organisation in two ways, for example two names or two phone numbers. It compares the site with itself. It does not say which value is right, or what a search engine or AI system believes about the brand.

## When to use
- `/geo-audit` after a crawl run, when `geo-entity-conflict` or `geo-no-sameas` is in the report.
- Not for: checking the profiles behind `sameAs`, Wikidata or a knowledge panel, or business listings on other sites.

## Inputs
- A crawl run ingested into `crawl_results`. Only the JSON-LD of pages that answered 200 is read.
- Observations `entity_conflict` (per page: how many properties disagree with another page) and `organization_sameas` (per site: 1 or 0).

## Tools
- `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo geo-audit --origin <origin>`.
- `crawl_extract_structured_data` for one URL, to see the blocks as written.

## Method
1. Read the line "Organization and WebSite properties that differ between pages" in the section "Trust signals and readability". Each line under it gives the property, the values, how many pages have each value and one example page.
2. Compared properties: `name`, `logo`, `telephone`, `address` and `sameAs` of Organization blocks (also Corporation, LocalBusiness, Store, Restaurant, OnlineStore, OnlineBusiness and NGO), and `name` of WebSite blocks. Nodes inside `@graph` are included.
3. Before the comparison, case is ignored in names and addresses, phone numbers are reduced to their digits, and `sameAs` is compared as a set. So `+90 212 ...` and `0212 ...` count as different.
4. Sort each difference into one of these, by opening the example pages:
   - an old or mistyped value: one value on most pages, another on a few;
   - two sources writing markup, such as a theme and a plugin: the values split by page type;
   - separate entities, such as branches or language versions of a name: not a mistake. Each branch needs its own `@id`, and the check then stops comparing them.
5. Ask the owner which value is right. The number of pages does not decide it.

## Evidence rules
- `geo-entity-conflict` is measured and cites the `entity_conflict` observation of every page that takes part. Quote the values from the report.
- `geo-no-sameas` is measured on the crawled pages only.
- The cause (step 4) is your reading. Label it as inferred and name the pages you opened.

## Output schema
Findings `geo-entity-conflict` and `geo-no-sameas`, and the lines in "Trust signals and readability".

## Quality checks
- A property that is missing on some pages is not a difference. Do not report it as one.
- "0 properties differ" means the blocks that were found agree. With no Organization block it means nothing: check "Pages with structured data" and the `sameAs` line first.
- Blocks with different `@id` values are not compared, so a brand split over two `@id` values stays hidden.

## Missing and failed data
- Not measured: names in visible text, titles, `og:site_name`, microdata or RDFa; the Organization name against the WebSite name; organisations nested in another block, such as the `publisher` of an article; whether `sameAs` links work or belong to the brand; any source outside the site.
- Markup added by JavaScript is missing from a static crawl. Say so, and crawl with `render=true` to include it.
- The comparison covers the crawled pages. If the report says the crawl is partial, say that too.
