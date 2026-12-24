# Second opinion on a claude-seo audit

`/verify-external <audit-data.json>` checks what a [claude-seo](https://github.com/AgricIDaniel/claude-seo) audit
claims against our own crawl of the site. claude-seo's findings are free text, so Claude writes down what each one
claims as a small typed record and the `awesome-seo` CLI decides those records from crawl rows.

## Reading the report

| Verdict | Meaning |
|---|---|
| confirmed | every tested fact of the finding holds in our crawl |
| partly confirmed | some hold, the others could not be tested |
| mixed | some hold, some do not |
| contradicted | none of the tested facts is what our crawl shows |
| not checkable | nothing in the finding could be tested; the reason is printed |

"confirmed" says nothing about the severity or the advice. "contradicted" means our crawl does not show the fact on
the crawl date: the site may have changed since the claude-seo audit.

Each verdict prints the sentence quoted from the finding, the claim that was tested, the value seen and the crawl row
it came from. Read the quote and the claim together: the translation is the step a model does, so it is the step to
check. "URL chosen by the translator" marks a URL the finding does not name.

## What it needs

- A crawl of the site (`/sitemap-sync`, then `/crawl-run`). Without a full crawl, inlink claims are decided only when
  the links already seen settle them.
- Chrome, for claims about the rendered page.

Without `--run`, the newest crawl row of each URL is used, raw and rendered apart. A verdict from a row older than
the audit says so, and links on pages last crawled before it are not counted. Up to 50 URLs that a claim names and no run has, or has only from before the audit, are crawled
first, on the audited origin only, under the crawler's usual limits.

## Limits

- Not tested: search results, store listings, social profiles, content quality, scores, severity, advice.
- Words are counted on the whole page and, where the page has one, in `<main>`; images without `alt` with and without
  the empty ones. A claim that holds under one count and not the other is not checkable.
- A schema property claim asks whether any item of that type carries the property.
- Image counts stop at 100 per page, the crawler's limit, and are then a lower bound.
- Only claude-seo's `audit-data.json` (contract 3.0.0) is read, at most 5 MB and 500 findings.

## Safety

The audit file is untrusted. The CLI runs nothing from it, rejects a claims file whose quotes are not in the findings
or whose URLs leave the audited origin, and writes only files under `data/`. The command tells Claude to read the
file as data and to call no write tool.
