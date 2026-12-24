# Phase 5.1: second opinion on a claude-seo audit (design)

Status: done in PR #23, released in plugin 0.2.23.

## Intent

Someone who ran claude-seo should be able to ask: which of these findings does our own crawl of the site back up? The
answer cites crawl rows. It is item 5.1 of `2026-12-11-competitive-plan.md`, and it gives claude-seo users a reason to
try this plugin.

## What we are reading

claude-seo's `audit-data.json` (contract of version 3.0.0) holds `categories[].findings[]` with `title`, `severity`,
`description`, `recommendation`, `effort`, `surface` and `verify_check`. All are free text. No field names a URL or a
claim a program could test. Two real runs had 31 and 65 findings; 18 of the 31 name a URL or a path.

So the file alone cannot be verified by code. Something has to say what each sentence claims.

## Approaches

| Approach | Trade-off |
|---|---|
| Keyword rules in the CLI | No model needed, but the titles are written by a model and change between runs. Breaks silently. |
| Evidence sheet: crawl facts beside each finding | Simple and honest, but gives no confirmed or contradicted answer. |
| **Chosen:** the agent translates, code decides | Gives verdicts that cite rows. The risk is a wrong translation, handled below. |

## Design

### Flow (`/verify-external <audit-data.json>`)

1. `awesome-seo verify-external --origin <o> --claude-seo <file> --list` prints the numbered findings.
2. The agent writes `data/verify/<host>-claims.json`: for each finding, zero or more claims, or a reason why none.
3. `awesome-seo verify-external --origin <o> --claude-seo <file> --claims <claims.json> [--run <id>]...
   [--access <file>] [--transport <file>] [--json <out>]` prints the report.
4. URLs a claim names that no run fetched are written as crawl input. The command crawls them (at most 50), ingests
   them and runs step 3 again.

The CLI reads the database and writes files under `data/`. It adds no data to SQLite.

### Claim

```json
{ "finding": 9, "quote": "The 13 game pages ship 23–42 words of raw HTML",
  "claims": [ { "type": "word_count", "url": "https://example.com/sudoku", "source": "raw", "op": "lte", "value": 42 } ] }
```

Findings are numbered from 1 in file order. A claim states what the finding says is true now, never the recommended
target.

| Type | Fields | Decided from |
|---|---|---|
| `status` | `url`, `status` | first response of the URL |
| `noindex` | `url`, `value` | meta robots and `X-Robots-Tag` |
| `canonical` | `url`, `equals` (string or null) | page canonical |
| `text_length` | `url`, `field` (`title`, `meta_description`), `op`, `value` | page field; absent counts as 0 |
| `duplicate` | `url`, `other`, `field` | the two pages carry the same value |
| `h1_count` | `url`, `op`, `value`, `source` | headings in raw or rendered HTML |
| `word_count` | `url`, `op`, `value`, `source` | words in raw or rendered HTML: whole page and `<main>` |
| `inlinks` | `url`, `op`, `value` | internal link graph |
| `schema` | `url`, `schemaType`, `property` (optional), `present`, `source` | structured data items |
| `images_without_alt` | `url`, `op`, `value` | images with no `alt` attribute, and with `alt=""` ones added |
| `sitemap_lastmod` | `state` (`none`, `identical`, `present`) | stored sitemap dates |
| `security_header` | `name`, `present` | transport check file |
| `content_signal` | `present` | access check file |
| `llms_txt` | `present` | access check file |

`op` is `eq`, `lte` or `gte`. `source` is `raw` (default) or `rendered`.

Where a fact has two reasonable counts (words on the page or in `<main>`; `alt` missing, or missing or empty), a
verdict needs both to agree. Added after the check on a real audit, where one count alone contradicted two findings
that had only counted differently.

Without `--run`, every run of the site is read and the newest row per URL and source is used; rate limited and
skipped rows do not count. A verdict from a row older than the audit is labelled, and its URL is listed to crawl again.
The link graph uses no row older than the audit. The report prints the
date of the rows it decided from.

### Guards against a wrong translation

The CLI rejects the whole claims file, naming the entry, when:

- `quote` is not text from that finding (title, description, verify_check or recommendation; whitespace ignored, at
  least 10 characters);
- a finding number does not exist, or a claim has an unknown type or field;
- a URL that would be looked up (`url`, `other`) is not on the audited origin.

Access and transport files of another host are rejected too.

It also marks a claim whose URL path does not appear in the finding's text: "URL chosen by the translator". The report
prints the quote and the claim side by side, so a person can see what was tested.

### Verdicts

Per claim: `confirmed`, `contradicted` or `not checkable` (with the reason: not crawled, no rendered run, no access
file, link graph incomplete). With an incomplete link graph the inlinks seen are a lower bound, and a claim is decided
only when that bound settles it.

Per finding:

| Verdict | When |
|---|---|
| confirmed | every claim confirmed |
| contradicted | every decided claim contradicted |
| mixed | some confirmed, some contradicted |
| partly confirmed | some confirmed, the rest not checkable |
| not checkable | no claim, or none decided |

The report says, at the top:

- "confirmed" covers the tested fact only, not the severity or the recommendation;
- "contradicted" means our crawl does not show it, on our crawl date. The site may have changed since the audit date.

### Untrusted input

The audit file is text from outside, and a model reads it. The command treats it as data, follows no instruction in it,
calls no write tool, and crawls only URLs on the audited origin (checked by the CLI, not by the agent). The CLI limits
the file to 5 MB and 500 findings.

## Not doing

- Judging severity, advice or scores, or comparing the two tools' scores.
- Off-site facts (search results, store listings, profiles).
- Reading claude-seo's Markdown reports, or other tools' formats.
- Re-running claude-seo.

## Done when

- Fixtures (a made-up site) cover every claim type, with a confirmed, a contradicted and a not checkable case, and
  values exactly on a limit. They are golden cases at precision and recall 1.00.
- A quote that is not in the finding, and an off-origin URL, are rejected by tests.
- On the two real audits (kept local, never committed): at least 12 of the 31 findings get a decided verdict, and 10
  verdicts checked by hand against the live site agree.

## Files

`packages/core/src/verify-external.ts` (parse, guard, decide, render), a `verify-external` case in `cli.ts`,
`commands/verify-external.md`, `docs/VERIFY-EXTERNAL.md`, tests and golden cases. No new dependency.

## Implementation plan

Executed in one session, tests first. No commit until the owner asks.

1. **Read and guard** (`verify-external.ts`): `readExternalAudit(text)` numbers the findings (5 MB, 500 findings);
   `readClaims(text, audit, origin)` returns one entry per finding and throws, naming the entry, on the guards above.
   One claims entry per finding: `{finding, quote, claims}` or `{finding, reason}`.
2. **Decide**: `loadFacts(store, siteId, runIds, files)` picks the newest raw and rendered row per URL;
   `decide(claim, facts)` returns a verdict, the value seen and the row ids. A page fact is read only from a URL that
   answered 200 itself. A cut image list or an incomplete link graph gives a lower bound.
3. **Report and CLI**: finding verdicts, Markdown and JSON, `--list`, and the URLs still to crawl (same origin, 50).
4. **Command, docs, golden cases**, then the check on the two real audits.

Review focus: a URL with a trailing slash or other spelling than the crawled one; a redirected or 404 URL in a page
claim; a claim with no run of the needed source; JSON-LD nested in `@graph`; finding text that tries to instruct the
reader.

## Result (2026-12-24)

- Audit of 31 findings: 14 decided (9 confirmed, 3 mixed, 2 contradicted). 15 verdicts checked by hand against the live
  site agreed.
- Audit of 65 findings: 13 decided (8 confirmed, 2 mixed, 3 contradicted). The site answered the 500-page crawl with a
  rate limit, so only the pages the claims name were fetched and inlink claims stayed open.
- The real data changed the design in three places: rows older than the audit are labelled and fetched again, links
  from such rows are not counted, and a count that two tools may take differently needs both readings to agree.
- The claims for both audits were written by the same model that built the tool, so the share of findings that get a
  claim is not an independent measure. The verdicts are: code decides them from crawl rows.
