---
name: answer-coverage
description: Answer readiness: FAQPage markup on pages and question-form queries from Search Console. Use for AEO audits. In this version the join between queries and pages is not done; the report gives counts only.
---

## Purpose
Google Search no longer shows FAQ rich results (since May 2026, developers.google.com/search/updates): never promise a rich result for FAQ markup.

Show how many pages have FAQPage markup and how many question-form queries appear in Search Console data.

## When to use
- `/aeo-audit` after a crawl run and, when available, Search Console data.
- Not for: whether an AI assistant answers the question (out of scope for v1), or the questions and answers inside the markup (`faq-quality`).

## Inputs
- Crawl observations `has_faqpage`.
- Search Console query observations already ingested (optional).

## Tools
- `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo geo-audit --origin <origin>`.

## Method
1. Count pages with FAQPage markup (measured).
2. Count question-form queries in the ingested Search Console data (planned; the report says it is not joined yet).

## Evidence rules
- Counts are measured. This skill produces no finding; `faq-quality` does.

## Output schema
Section "Answer coverage (AEO)".

## Quality checks
- The count of pages is stated with the total crawled.

## Missing and failed data
- No Search Console data: say so. Do not infer question queries.
