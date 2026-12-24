# Monitoring

`/seo-monitor` collects the current state and `awesome-seo monitor` compares it with the last one. Nothing is sent anywhere: the result is printed and, when there is an alert, written to a file.

## Files

Under `data/alerts/<host>/`:

- `baseline.json`: the last known values. Delete or move it to start over.
- `<UTC time>.md`: one file per run that found something.

## What raises an alert

| Alert | When |
|---|---|
| New noindex | a page that could be indexed now carries `noindex` (meta robots or `X-Robots-Tag`) |
| Status change | a URL answers with another status, including a new redirect |
| Canonical change | the canonical of a page differs |
| Dropped from the sitemap | a URL listed last time is not listed now |
| Lost impressions | a page with at least `gscMinImpressions` (20) lost `gscDropPercent` (80) percent or more |
| CrUX field regression | p75 LCP, INP or CLS moved to a worse rating, or rose `cruxRisePercent` (20) percent while not "good" |

The thresholds are project-defined, not ranking factors. Change them in `awesome-seo.json`:

```json
"monitor": { "gscMinImpressions": 50, "gscDropPercent": 60, "cruxRisePercent": 25 }
```

Each alert is reported once: the new value becomes the baseline.

## Missing data is never a change

A value that was not observed keeps its last known value and the report lists it under "Not checked". This covers a failed or rate-limited fetch, a page outside the sample, a sitemap list cut by the URL cap or a failed child sitemap, a truncated Search Console result, a Search Console period that is not newer or has another length, and a page CrUX has no data for.

A large site is checked on a sample (`sample-urls`). The sample stays the same while the sitemap stays the same, so status, noindex and canonical changes are seen only for the sampled pages.

## Running it on a schedule

The plugin installs no schedule. Two ways to set one up yourself; a weekly run fits the 28-day Search Console window.

- `VERIFY:` cron with Claude Code in print mode. Run it in the project folder and allow only the read tools:

  ```cron
  0 7 * * 1 cd /path/to/project && claude -p "/awesome-seo:seo-monitor" --allowedTools "mcp__plugin_awesome-seo_crawl__crawl_discover_sitemap" "mcp__plugin_awesome-seo_crawl__crawl_fetch_pages" "mcp__plugin_awesome-seo_google__google_gsc_search_analytics" "mcp__plugin_awesome-seo_performance__performance_crux_query" "Bash(npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo *)" "Bash(date -u *)" >> monitor.log 2>&1
  ```

  Cron has a short `PATH` and does not read your shell profile, so keys must be in the project's `.env`.
- `VERIFY:` a scheduled task in Claude Code (`/schedule`) runs in the cloud, where this project's local database and `.env` are not available. Use a local scheduler.
