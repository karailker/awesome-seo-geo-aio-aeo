# Full test matrix: awesome-seo and claude-seo

Date: 2026-12-08. awesome-seo: plugin 0.2.9, core 0.2.11. claude-seo: commit b209a09 (2.7.1).

Verdicts: `pass`, `fail`, `ran` (completed live; its output was not fully verified), `defect N` (see the numbered findings at the end), `no counterpart`, `key needed`, `not compared`. A blank is not allowed.

## Offline results

| Check | Result |
|---|---|
| awesome-seo `corepack pnpm verify` | pass: core 283, google 28, yandex 20, bing 9, performance 21, crawl 85 |
| awesome-seo `corepack pnpm evaluate` | pass: 14 of 14 |
| awesome-seo `claude plugin validate .` | pass with warnings |
| awesome-seo MCP stdio smoke (network off, no credentials) | pass: 39 of 39 tools answered, no stack trace, 5 servers stayed up |
| awesome-seo approval hook | pass: blocks without a proposal, when the CLI is missing and on bad input |
| claude-seo test suite (sandboxed) | pass: 4957 passed, 30 skipped (3 of them need DNS and were rerun with network) |

## awesome-seo: MCP tools

| Server | Tool | Offline protocol | Live |
|---|---|---|---|
| google | `google_health` | pass | pass |
| google | `google_capabilities` | pass | pass |
| google | `google_gsc_list_properties` | pass | pass |
| google | `google_gsc_search_analytics` | pass | pass |
| google | `google_gsc_inspect_url` | pass | pass |
| google | `google_gsc_submit_sitemap` | pass | pass: blocked without a proposal; never sent |
| google | `google_gsc_list_sitemaps` | pass | pass |
| google | `google_ga4_get_metadata` | pass | pass |
| google | `google_ga4_run_report` | pass | pass |
| google | `google_merchant_list_products` | pass | pass |
| google | `google_merchant_list_product_issues` | pass | pass |
| yandex | `yandex_health` | pass | pass |
| yandex | `yandex_capabilities` | pass | pass |
| yandex | `yandex_metrica_report` | pass | pass (site-b.example, 0.2.4 build called directly) |
| yandex | `yandex_webmaster_hosts` | pass | pass (site-b.example, 0.2.4 build called directly) |
| yandex | `yandex_webmaster_host_summary` | pass | pass (site-b.example, 0.2.4 build called directly) |
| yandex | `yandex_webmaster_search_queries` | pass | pass (site-b.example, 0.2.4 build called directly) |
| yandex | `yandex_webmaster_indexing` | pass | pass (site-b.example, 0.2.4 build called directly) |
| yandex | `yandex_webmaster_in_search_urls` | pass | pass (site-b.example, 0.2.4 build called directly) |
| yandex | `yandex_webmaster_add_sitemap` | pass | pass: blocked without a proposal; never sent |
| bing | `bing_health` | pass | pass |
| bing | `bing_capabilities` | pass | pass |
| bing | `bing_search_stats` | pass | pass |
| bing | `bing_page_stats` | pass | pass |
| bing | `bing_url_info` | pass | pass |
| bing | `bing_submit_url` | pass | pass: blocked without a proposal; never sent |
| performance | `performance_health` | pass | pass |
| performance | `performance_capabilities` | pass | pass |
| performance | `performance_psi_run` | pass | pass |
| performance | `performance_lighthouse_local_run` | pass | pass |
| performance | `performance_crux_query` | pass | pass (key added later; 0.2.3 build called directly) |
| performance | `performance_crux_history` | pass | pass (key added later; 0.2.3 build called directly) |
| crawl | `crawl_health` | pass | pass |
| crawl | `crawl_capabilities` | pass | pass |
| crawl | `crawl_discover_sitemap` | pass | pass |
| crawl | `crawl_fetch_pages` | pass | pass |
| crawl | `crawl_extract_structured_data` | pass | pass |
| crawl | `crawl_check_access` | pass | pass |
| crawl | `crawl_check_transport` | pass | pass |

## awesome-seo: commands

| Name | Static (plugin structure test) | Live |
|---|---|---|
| /aeo-audit | pass | ran |
| /aio-audit | pass | ran |
| /approve-action | pass | pass (list only; approving was not run) |
| /connections-check | pass | ran |
| /crawl-run | pass | defect 4 |
| /ecommerce-audit | pass | defect 2 |
| /geo-audit | pass | ran |
| /page-audit | pass | ran |
| /perf-audit | pass | ran |
| /schema-generate | pass | ran |
| /seo-audit | pass | defect 1 |
| /seo-doctor | pass | ran |
| /seo-setup | pass | ran |
| /site-audit | pass | defect 1, 3, 7 |
| /site-check | pass | defect 1, 3, 5 |
| /sitemap-generate | pass | ran |
| /sitemap-sync | pass | defect 4, 6 |
| /technical-audit | pass | defect 3 |

## awesome-seo: agents

| Name | Static (plugin structure test) | Live |
|---|---|---|
| evidence-auditor | pass | ran |
| performance-analyst | pass | ran |
| search-analyst | pass | ran |
| traffic-analyst | pass | ran |
| visibility-analyst | pass | ran |

## awesome-seo: skills

| Name | Static (plugin structure test) | Live |
|---|---|---|
| aeo/answer-coverage | pass | defect 2 |
| aeo/structured-data-validation | pass | defect 2 |
| aio/crawler-access | pass | defect 2 |
| aio/machine-readable-content | pass | defect 2 |
| aio/source-attribution | pass | defect 2 |
| analytics/ai-referral-traffic | pass | defect 2 |
| analytics/organic-attribution | pass | defect 2 |
| ecommerce/merchant-feed-health | pass | defect 2 |
| geo/citation-readiness | pass | defect 2 |
| intelligence/evidence-validation | pass | defect 2 |
| intelligence/report-generation | pass | defect 2 |
| performance/cwv-diagnosis | pass | defect 2 |
| seo/indexation-analysis | pass | defect 2 |
| seo/query-analysis | pass | defect 2 |
| seo/schema-generation | pass | defect 2 |
| seo/sitemap-reconciliation | pass | defect 2 |
| seo/technical-audit | pass | defect 2 |

## claude-seo: skills and their counterpart here

| claude-seo skill | awesome-seo | Live comparison |
|---|---|---|
| seo | /site-audit | not compared |
| seo-agentic | no counterpart | no counterpart |
| seo-audit | /site-audit, /site-check, /seo-audit | not compared |
| seo-backlinks | no counterpart | no counterpart |
| seo-bing | bing MCP, approval-gated submit; no IndexNow | not compared |
| seo-cluster | no counterpart | no counterpart |
| seo-competitor-pages | no counterpart | no counterpart |
| seo-content | partial: thin content and answer coverage; no E-E-A-T | not compared |
| seo-content-brief | no counterpart | no counterpart |
| seo-dataforseo | no counterpart (key needed) | no counterpart |
| seo-drift | partial: `awesome-seo diff` | not compared |
| seo-ecommerce | /ecommerce-audit | not compared |
| seo-flow | no counterpart | no counterpart |
| seo-geo | /geo-audit, /aio-audit, /aeo-audit | not compared |
| seo-google | google and performance MCP; no Keyword Planner, NLP or Indexing API | not compared |
| seo-hreflang | partial: technical audit checks; no generation | not compared |
| seo-image-gen | no counterpart (key needed) | no counterpart |
| seo-images | partial: alt, dimensions, lazy first image; no file size or format | compared on 7 pages (on-page checks only) |
| seo-local | no counterpart | no counterpart |
| seo-maps | no counterpart | no counterpart |
| seo-page | /page-audit | compared on 7 pages (on-page checks only) |
| seo-plan | no counterpart | no counterpart |
| seo-posthog | no counterpart (key needed) | no counterpart |
| seo-programmatic | no counterpart | no counterpart |
| seo-schema | /schema-generate, structured-data-validation | not compared |
| seo-shopify | partial: crawl signature | not compared |
| seo-sitemap | /sitemap-sync, /sitemap-generate | not compared |
| seo-sxo | no counterpart | no counterpart |
| seo-technical | /technical-audit | compared on 7 pages (on-page checks only) |

## claude-seo: agents and extensions

- 20 agents: judged with the skill of the same topic above; not run live.
- Extensions: ahrefs, banana, bing-webmaster, dataforseo, firecrawl, matomo, posthog, profound, seranking, shopify, unlighthouse. Paid or hosted services: key needed.

## claude-seo: scripts

`referenced` means a test file names the script; it is not a coverage measure.

| Script | Test suite |
|---|---|
| agent_ux_check.py | referenced |
| agentic_check.py | referenced |
| agentic_fix.py | referenced |
| analyze_visual.py | referenced |
| backlinks_auth.py | referenced |
| bing_webmaster.py | referenced |
| browser_proxy.py | referenced |
| capture_screenshot.py | referenced |
| commoncrawl_graph.py | referenced |
| consistency_check.py | referenced |
| content_humanize.py | referenced |
| content_quality.py | referenced |
| content_verify.py | referenced |
| crawl_site.py | referenced |
| crux_history.py | referenced |
| dataforseo_costs.py | referenced |
| dataforseo_merchant.py | referenced |
| dataforseo_normalize.py | referenced |
| domain_history.py | referenced |
| drift_baseline.py | referenced |
| drift_compare.py | referenced |
| drift_history.py | not referenced |
| drift_report.py | referenced |
| fetch_page.py | referenced |
| ga4_report.py | referenced |
| gbp_deprecation_lint.py | referenced |
| google_auth.py | referenced |
| google_properties.py | referenced |
| google_report.py | referenced |
| gsc_inspect.py | referenced |
| gsc_query.py | referenced |
| indexing_notify.py | referenced |
| indexnow_submit.py | referenced |
| iptc_ai_label.py | referenced |
| keyword_discover.py | referenced |
| keyword_planner.py | referenced |
| keywordseverywhere_api.py | referenced |
| lcp_subparts.py | referenced |
| lighthouse_agentic.py | referenced |
| matomo_auth.py | referenced |
| matomo_report.py | referenced |
| metadata_template.py | referenced |
| moz_api.py | referenced |
| nlp_analyze.py | referenced |
| page_checks.py | referenced |
| pagespeed_check.py | referenced |
| parasite_risk.py | referenced |
| parse_html.py | referenced |
| portability_check.py | referenced |
| preload_check.py | referenced |
| profile_paths.py | referenced |
| release_sign.py | not referenced |
| render_page.py | referenced |
| runtime.py | referenced |
| schema_ecommerce_validate.py | referenced |
| schema_generate.py | referenced |
| seo_updates.py | referenced |
| shopify_crawl.py | referenced |
| shopify_env.py | referenced |
| sitemap_discovery.py | referenced |
| sync_flow.py | referenced |
| transport_check.py | referenced |
| ucp_check.py | referenced |
| unlighthouse_run.py | referenced |
| url_safety.py | referenced |
| validate_audit_data.py | referenced |
| validate_backlink_report.py | referenced |
| verify_backlinks.py | referenced |
| verify_release.py | referenced |
| youtube_search.py | referenced |

## Live run, 2026-12-08

All 18 commands ran headless on site-a.example and exited 0. Exit 0 does not mean the output is correct.
The sessions could read the site-a project memory, which holds notes from earlier runs.

Confirmed from data or code, none fixed:

1. High: Bing impressions summed over every collection (report 415, correct 91). `report/seo-audit.ts` `bingTrafficLines`.
2. High: the 17 skills are not registered by Claude Code (nested `skills/<area>/<name>/`).
3. High: `first_image_lazy` is a false positive (953 pages): the first image in `<main>` is a 120 px sticky cart thumbnail; the hero has `fetchpriority=high`.
4. Medium: `urlCap` from `awesome-seo.json` is not applied; `seed` without `--url-cap` resets it to 500.
5. Medium: `audit` without `--run` picks the largest crawl run, not the newest.
6. Medium: `/sitemap-sync` tells the model to run `seed` without `--origin`.
7. Medium: `audit` cannot include performance, Merchant or change sections.
8. Low: servers report version 0.0.1; Yandex returns AUTH_EXPIRED when no token is set; invented timestamps in snapshot names.
9. Security: the write approval gate exists only in the plugin hook.

Second batch: the 15 tools no command called (12 ok, 3 missing token or key), the four remaining agents (all ran;
two of them noticed defect 1) and the approval gate end to end (3 of 3 write calls blocked, targets did not exist).
35 of 39 tools ran live in this batch (the two CrUX tools later returned data); 4 Yandex Webmaster tools need a token. The gate covers only this plugin's write tools,
not write tools of other MCP servers in the same session.

Other checks:

- The 20 listed orphan pages are real: no other crawled page links to them.
- claude-seo `page_checks.py` on 7 saved pages: title and description length, h1, images, alt, dimensions and
  canonical agree. It shares defect 3. It flags two links that have visible text; we report none.
- Lab performance varies too much to quote from one run: PSI scored the same pages 62-66 on 2026-12-07 and 91-99 on
  2026-12-08; local Lighthouse scored 63 on 2026-12-08. Cause not identified.

Not done: output of the commands marked `ran` was not checked value by value; claude-seo's skills and agents were
not run live (only its test suite and page checks); approving and executing a real write; Yandex with a token.

## Fixes after the run (plugin 0.2.10, core 0.2.12, MCP packages 0.2.3)

Findings 1 to 9 are fixed in the repository, each with a test. The tables above show the state of the 0.2.9 run.
Not yet verified live with the new versions; that needs the npm publish and the plugin update.

CrUX with a key (2026-12-08): the origin has field values; the two page URLs tried are not in the dataset; the history
has 25 weekly periods, of which 7 carry LCP values and 4 INP values.

## Live check of plugin 0.2.10, core 0.2.12, MCP packages 0.2.3 (2026-12-08, auto memory off)

Confirmed on site-a.example: server versions; both CrUX tools; the hook gate (3 of 3 blocked) and the published Bing
package refusing on its own without plugin or hook; `urlCap` applied (571 of 571 URLs); `/sitemap-sync` without an
error; `/ecommerce-audit` loading its skill; Bing site total 91; the audit with performance, Merchant (134 disapproved)
and change sections; one lazy first image left (a real one, in the middle of a blog article).

Still open, found by this run:

- A. Bing sitemap reconciliation counts pages by the collection window, not by the row date: 9 pages, 5 in the period.
- B. Yandex Metrica is not listed under Missing data when it is not configured.
- C. Gaps stated only in the report body (titles judged on a subset, nothing rendered, GEO on sitemap URLs only).
- D. Saving performance results for `--performance` needed a script written by the model; the tools have no `output_path`.
- E. The score rounds to 100 while a high finding exists.
- F. `/site-audit` does not tell the model where its file-name timestamp comes from.

A to F are fixed in plugin 0.2.11, core 0.2.13 and `awesome-seo-mcp-performance` 0.2.4, each with a test.

Plugin 0.2.11 was checked live with `/site-check`: the model used `output_path` for performance results, 5 Bing
pages, the new missing-data lines. Plugin 0.2.12 and core 0.2.14 add: one approval per write, and `output_path` on
`crawl_check_access` and `crawl_check_transport`.

Yandex with tokens (2026-12-08, site-b.example): the six read tools returned data (3 hosts, 37 searchable pages,
0 search queries, 270 Metrica visits), and Metrica and the in-search list appeared correctly in an SEO report built on
a copy of the database. The write tool was not run.

Real write, end to end (2026-12-08, plugin 0.2.12, core 0.2.14, google 0.2.4): a proposal for
`gsc_submit_sitemap` was approved by the user, the sitemap was submitted once, `google_gsc_list_sitemaps` showed the
new `lastSubmitted`, a second call with the same payload was blocked by the hook ("proposal is executing"), and the
execution was recorded as `executed`.

Found while fixing the store (2026-12-08), fixed in plugin 0.2.13 and Bing 0.2.5: all 1060 "image without width or
height" pages were one tracking pixel inside `<noscript>`; accepted Bing submissions were reported as
`submitted: false` (12 live calls answered `{"d":null}` and used 12 of the quota). Still open: the Merchant report
does not say which destination rejected a product.

Closed (2026-12-10): the Merchant tool and report now split product issues and disapproved products by reporting context, so free listings, Shopping ads and ad-only rejections are counted apart.
