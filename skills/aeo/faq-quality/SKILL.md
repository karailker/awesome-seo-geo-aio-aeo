---
name: faq-quality
description: Quality of the questions and answers in FAQPage JSON-LD: questions without an answer, very short answers, the same question on several pages. Use for AEO audits of sites with FAQ markup. Does not promise a rich result.
---

## Purpose
Show which questions in a site's FAQPage markup are incomplete, answered in a few words, or repeated on other pages.

Google Search no longer shows FAQ rich results (since 7 May 2026, developers.google.com/search/updates, read 2026-12-24). Never promise a rich result, and never give one as the reason to add or fix FAQ markup. VERIFY: how other search engines and AI systems use FAQPage markup is not documented here; do not claim that they do.

## When to use
- `/aeo-audit` after a crawl run, when the report counts pages with FAQPage markup.
- Not for: counting FAQ pages or question-form queries (`answer-coverage`), JSON that does not parse or a FAQPage without `mainEntity` (`structured-data-validation`), or writing markup (`schema-generation`).

## Inputs
- A crawl run ingested into `crawl_results`. Questions are read from FAQPage JSON-LD, also inside `@graph`, on pages that answered 200.
- Observations per page with FAQPage markup: `faq_questions`, `faq_incomplete`, `faq_short_answers`, `faq_shared_questions`.

## Tools
- `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo geo-audit --origin <origin>`.
- `crawl_extract_structured_data` for one URL, to see a question as written.

## Method
1. Incomplete: a question without a question text, or without text in `acceptedAnswer`. An answer made only of HTML tags has no text (measured).
2. Short answer: under 5 words after HTML tags are removed (project threshold, inferred). Exactly 5 words is not flagged. Answers in Chinese, Japanese, Thai and other scripts without spaces between words are not judged.
3. Shared question: the same question text on 2 or more pages, ignoring case and end punctuation (measured). Redirected URLs and pages whose canonical is another URL are left out, so query variants do not count. The report says whether the answers differ.
4. Read the shared questions first where the answers differ: the site contradicts itself, or the answer depends on the page and the question should say so. The same question with the same answer, such as delivery terms on every product page, can be intended.
5. Read each short answer before calling it a problem. "Yes, free of charge." can be a complete answer.

## Evidence rules
- `aeo-faq-incomplete` and `aeo-faq-shared-question` are measured. `aeo-faq-short-answer` is inferred, with low confidence.
- Each finding cites the observation of every page it counts.
- Whether an answer is correct, helpful or up to date is your reading of the text. Label it as inferred and quote the answer.

## Output schema
Findings `aeo-faq-incomplete`, `aeo-faq-short-answer` and `aeo-faq-shared-question`, and the question lines in the section "Answer coverage (AEO)".

## Quality checks
- The threshold is named as project-defined, not as a rule of a search engine.
- No finding means the questions that were read passed three checks. It does not mean the answers are good.
- Pages without FAQPage markup are not reported as a problem.

## Missing and failed data
- Not measured: whether the questions and answers are in the visible page (the crawl stores headings, a word count and a hash, not the page text); FAQ sections without markup; FAQPage in microdata or RDFa; QAPage; a question repeated on one page; two questions with the same meaning in other words; whether the answer is right.
- A question or answer given as an `@id` that is not on the page is not judged. The report counts these under "Missing data".
- Markup added by JavaScript is missing from a static crawl. Say so, and crawl with `render=true` to include it.
