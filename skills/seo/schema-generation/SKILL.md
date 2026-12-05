---
name: schema-generation
description: Write JSON-LD structured data for one page from facts found on that page. Use when the user asks to add or generate schema markup. Never invents values and never changes the site.
---

# Schema generation

1. Read the page with `mcp__plugin_awesome-seo_crawl__crawl_extract_structured_data` (`render: true` if the static page has no text). Note the existing markup and its types.
2. Pick the schema.org type that matches the visible content (Organization, WebSite, Article, Product, BreadcrumbList, LocalBusiness and so on). Extend existing markup; do not add a second block for the same entity.
3. Use only values visible on the page or given by the user. For a missing value, ask or leave the property out and list it. Never invent ratings, reviews, prices, authors or dates.
4. Do not promise a rich result. Google no longer shows FAQ or How-to rich results; check `developers.google.com/search` before saying a type has one.
5. Output one JSON-LD block, the list of properties left out, and say it should be checked with Google's Rich Results Test before publishing. Do not edit or publish the site.
