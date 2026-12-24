# MCP servers and tools

Status: implemented as of 2026-11-05. Tool names are `<prefix>_<action>`. In Claude Code they appear as `mcp__plugin_awesome-seo_<server>__<tool>`.

## Servers

| Server | Language | Sources | Write tools |
|---|---|---|---|
| `google` | TypeScript | Search Console, GA4 Data API, Merchant API (code only, deferred) | `google_gsc_submit_sitemap` |
| `yandex` | TypeScript | Yandex Metrica Stat API, Yandex Webmaster API v4 | `yandex_webmaster_add_sitemap` |
| `bing` | TypeScript | Bing Webmaster API | `bing_submit_url` |
| `performance` | TypeScript | PageSpeed Insights, CrUX API, local Lighthouse | none |
| `crawl` | Python (FastMCP) | Sitemap discovery, page fetching, extraction, AI access check | none |

Every server exposes `<prefix>_health` (credential presence only, never values) and `<prefix>_capabilities` (tools, read or write, and the credentials each needs).

Write tools are blocked unless an approved proposal exists for the exact payload. The PreToolUse hook (`hooks/scripts/validate-approval.mjs`) checks this before each call. See `docs/SECURITY-AND-APPROVAL.md`.

## Response envelope

All data tools return:

```ts
type ToolResult<T> = {
  ok: boolean;
  data?: T;
  source: string;            // "gsc", "ga4", "bing", "psi", "crux", "lighthouse-local", "crawl", "yandex_metrica", "yandex_webmaster", ...
  collectedAt: string;       // ISO 8601, UTC
  period?: { start: string; end: string };
  warnings: string[];
  errors: { code: string; message: string; retryable: boolean }[];
};
```

Write tools also return `startedAt` and `finishedAt` (the API call's own times). The approval record uses them.

A credential that is not set is `AUTH_MISSING`; one that the service rejects is `AUTH_EXPIRED` or `PERMISSION_DENIED`. Error codes: `AUTH_MISSING`, `AUTH_EXPIRED`, `PERMISSION_DENIED`, `QUOTA_EXCEEDED`, `NOT_FOUND`, `RATE_LIMITED`, `UPSTREAM_ERROR`, `INVALID_INPUT`, `TIMEOUT`.

Data tools that write files take `output_path`, relative to the data directory (`AWESOME_SEO_DATA_DIR`, default `./data`). The path must stay inside that directory and end in `.jsonl`.

## Google server

| Tool | Input (summary) | Notes |
|---|---|---|
| `google_gsc_list_properties` | none | Search Console properties and permission level. |
| `google_gsc_search_analytics` | `site`, `start_date`, `end_date`, `dimensions` (page, query, country, device), `row_limit` ≤ 25000, `output_path` | JSONL. Delay warning. VERIFY: row limit. |
| `google_gsc_inspect_url` | `site`, `url` | URL Inspection. VERIFY: 2000 per property per day, 600 per minute. Not called live yet. |
| `google_gsc_list_sitemaps` | `site` | Sitemaps with status. |
| `google_gsc_submit_sitemap` *(write)* | `site`, `feedpath` | Webmasters scope. Verified live (2026-11-05). |
| `google_ga4_get_metadata` | `property_id` | Dimension and metric names. |
| `google_ga4_run_report` | `property_id`, `start_date`, `end_date`, `dimensions`, `metrics`, `limit` ≤ 100000, `output_path` | JSONL. User and session identifiers are refused. |
| `google_merchant_list_products` | `account?`, `page_size` ≤ 250 | Deferred (P9): the site sells no products. Code only. |
| `google_merchant_list_product_issues` | `account?`, `page_size` ≤ 250, `output_path?` (.json) | Deferred (P9). Issues grouped by code, each split by reporting context with `resolution` and `documentation`; distinct disapproved products per reporting context (`disapprovedProductsByContext`); products disapproved only on ad surfaces; destination statuses of products that are not approved everywhere. Products per group are capped at 40 in the tool result (warning); `output_path` saves the full result. VERIFY: destinationStatuses fields (read from a live response, 2026-12-08). |

## Yandex server

| Tool | Input (summary) | Notes |
|---|---|---|
| `yandex_metrica_report` | `counter_id?`, `date1`, `date2`, `metrics`, `dimensions`, `limit`, `output_path?` | Aggregated only; visitor dimensions refused. Sampling and row-limit warnings. Verified live. |
| `yandex_webmaster_hosts` | none | Hosts and verification state. |
| `yandex_webmaster_host_summary` | `host_id` | SQI, searchable and excluded page counts. |
| `yandex_webmaster_search_queries` | `host_id`, `limit` | Popular queries by shows. |
| `yandex_webmaster_indexing` | `host_id` | In-search history, sitemaps with error counts, recrawl quota. |
| `yandex_webmaster_in_search_urls` | `host_id`, `output_path?` | Per-URL in-search samples (snapshot). JSONL for core ingest. |
| `yandex_webmaster_add_sitemap` *(write)* | `host_id`, `sitemap_url` | POST to the host's sitemaps path. Live attempt on 2026-11-05 returned 405 (host write route closed); Yandex Webmaster was read-only during an incident. Retry later. |

## Bing server

| Tool | Input (summary) | Notes |
|---|---|---|
| `bing_search_stats` | `site`, `start_date?`, `end_date?`, `output_path?` | Daily impressions and clicks (Rank and Traffic). |
| `bing_page_stats` | `site`, `output_path?` | Per-page, per-day stats. Page URLs are `www`, as in the sitemap. |
| `bing_url_info` | `site`, `url` | Crawl and discovery dates, HTTP status. |
| `bing_inbound_links` | `site`, `output_path?` (.jsonl), `max_targets?` (default 10) | Linked pages with counts, and the linking pages and anchor texts of the most linked ones. VERIFY: GetLinkCounts, GetUrlLinks. |
| `bing_submit_url` *(write)* | `site`, `url` | POST SubmitUrl with a JSON body. Daily quota (VERIFY). Acceptance is only confirmed when the response is an explicit `true` or a later check shows it. |

## Performance server

| Tool | Input (summary) | Notes |
|---|---|---|
| `performance_psi_run` | `url`, `strategy` (mobile, desktop), `fallback_local` (default true) | Lab values (`lab_*`) and field values (`field_*`) in separate fields, plus opportunities. If PSI fails, the local Lighthouse run is used (`source: lighthouse-local`) and the PSI error goes into `warnings`. VERIFY: PSI quota. |
| `performance_lighthouse_local_run` | `url`, `strategy` | Local Chrome run. Lab values only. |
| `performance_crux_history` | `origin` or `url`, `form_factor`, `periods` (1 to 40) | Weekly p75 `field_*` series, including LCP image subparts. Response shape confirmed live 2026-12-05. |
| `performance_crux_query` | `origin` or `url`, `form_factor?` | `field_*` p75 values only. 404 means "not in dataset", reported as null, not zero. |

`performance_psi_run`, `performance_lighthouse_local_run` and `performance_crux_query` take an optional `output_path` (a `.json` file under the data directory) and then also save the result there, for `awesome-seo audit --performance`.

## Crawl server (Python)

| Tool | Input (summary) | Notes |
|---|---|---|
| `crawl_discover_sitemap` | `sitemap_url`, `output_path`, `url_cap` (default 500, at most 50000) | Index and gzip sitemaps. robots.txt checked; unreadable robots fails closed. |
| `crawl_fetch_pages` | `input_path` (discovery JSONL), `output_path`, `url_cap`, `store_raw_html` (default false), `render` (default false), `resume` (default false) | At most 10000 URLs and 30 minutes per call. Redirect chain, robots check on each hop, 1 request per second per host, retries on 5xx and timeouts. `resume` keeps the finished records of `output_path` and its run id and requests the rest; `data.remaining` counts them. `render=true` loads each page in headless Chrome (system binary, `CHROME_PATH`) and extracts the DOM after scripts ran. Images are not loaded. Chrome still requests the page's scripts, styles and fonts; the per-host limit does not cover those, and the result carries a warning saying so. |
| `crawl_check_transport` | `site_root`, `output_path?` (.json) | Certificate expiry, security headers, http to https redirect, www / non-www host. Three requests plus robots.txt; unknown values are null. Nothing written. |
| `crawl_extract_structured_data` | `url`, `render` (default false) | One page: on-page fields, headings, content hash, JSON-LD, microdata, RDFa, invalid JSON-LD count. `render=true` extracts the rendered DOM. Nothing written. |
| `crawl_check_images` | `pages_path` (crawl .jsonl), `output_path` (.json), `image_cap?` (default 100, max 500) | HEAD per image found by the crawl: status, size, content type. Robots and the per-host rate limit apply; other hosts must resolve to public addresses. Nothing else is written. |
| `crawl_common_crawl_rank` | `domain`, `output_path?` (.json), `release?`, `max_mb?` (default 500, max 3000) | Opt-in and slow: streams the Common Crawl domain ranks file (about 2.4 GB) and returns the domain's positions, or how far it read. VERIFY: file format. |
| `crawl_check_access` | `site_root`, `sample_urls` (up to 200), `output_path?` (.json) | Robots rules for AI user agents on the samples, and llms.txt. Unknown when robots is unreadable. VERIFY: agent tokens. |

Crawl signature: when `AWESOME_SEO_CRAWL_SIGNATURE_*` are set, requests over https to that exact host carry the store's signature headers (see `SECURITY-AND-APPROVAL.md`). Unusable values (missing, swapped, expired) are not sent and the crawl tools say why in `warnings`. A rate-limit page answered to headless Chrome is recorded as `RENDER_FAILED`.

Crawl record fields (one JSON line per URL): `run_id`, `url`, `fetched_at`, `status`, `final_url`, `redirect_chain`, `content_type`, `title`, `meta_description`, `canonical`, `lang`, `hreflang`, `headings`, `word_count`, `content_hash`, `structured_data`, `jsonld_syntax_errors`, `signals` (`meta_robots` and `x_robots_tag` as sent, `viewport`, `og`, `twitter_card`, `images` counts of total, missing_alt, missing_dimensions and lazy, `title_length` and `description_length` (characters, null when absent), `html_bytes`, `links`: unique same-host link targets without fragments, at most 1000; `static` (rendered pages only): title, canonical, meta_robots and word_count of the HTML before scripts ran; null when not extracted), `robots_allowed` (true, false, or null for unknown), `rendered` (true when the DOM came from headless Chrome, which `render=true` requests; false otherwise), `raw_html_path`, `errors` (`NOT_HTML` is informational: the URL was fetched but is not HTML, so it is not a failure and does not make the run partial; a failed render adds `RENDER_FAILED` and keeps the static HTML; a 429 is retried once, honouring a numeric `Retry-After` up to 60 s, and a persistent one is `RATE_LIMITED`, retryable; each 429 adds 2 s (at most 10 s) between requests to that host; when 3 of the last 10 URLs ended rate-limited, or after 30 minutes, the rest are written as `NOT_REQUESTED` without a request; each record is flushed as it is written). `signals` also describes the main content apart from header and footer (`main_word_count`, `main_heading_levels`, `first_image_lazy`) and counts `links_without_text`. The GEO word count and heading-order checks use the main content when the page has one.

## Adding a new tool

1. Confirm it fits an existing server and has one responsibility.
2. Add input and output schemas (Zod in TypeScript, Pydantic or typed dicts in Python).
3. Classify it as read or write. Write tools must go through the approval gate: add the action to `ACTION_RISK` in `packages/core/src/approval/engine.ts`, the tool-name mapping `TOOL_ACTIONS` in `packages/core/src/cli.ts`, and the matcher in `hooks/hooks.json`. The matcher uses the plugin tool names (`mcp__plugin_awesome-seo_<server>__<tool>`); a server declared outside the plugin gets a different name and is not gated.
4. Add fixture-based tests. Live checks are fine when they are read-only.
5. Add it to this file.
