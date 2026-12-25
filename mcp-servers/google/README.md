# @karailker/awesome-seo-mcp-google

MCP server for Google Search Console, GA4 and Merchant Center. Part of the awesome-seo Claude Code plugin (MIT).

## Run

```bash
npx -y @karailker/awesome-seo-mcp-google
```

If a fresh install says "No matching version found", retry with `npx -y --prefer-online @karailker/awesome-seo-mcp-google`.

## Tools

- `google_gsc_list_properties`
- `google_gsc_search_analytics`
- `google_gsc_inspect_url`
- `google_gsc_list_sitemaps`
- `google_gsc_submit_sitemap (write, approval gate)`
- `google_ga4_get_metadata`
- `google_ga4_run_report`
- `google_merchant_list_products`
- `google_merchant_list_product_issues`

Every server also has `google_health` and `google_capabilities`.

## Credentials

Read from environment variables, never from this package. Set one of:

- `GOOGLE_OAUTH_TOKEN_FILE`: your own sign-in, written by `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo auth login google`
- `GOOGLE_SERVICE_ACCOUNT_KEY_FILE`: a service account key file
- `GOOGLE_IMPERSONATE_SERVICE_ACCOUNT`: a service account to act as through gcloud

The Merchant tools also need `GOOGLE_MERCHANT_ACCOUNT_ID`.

Keep key files and token files outside the repository, with mode 600.

## More

Repository, setup, and the approval gate for write tools: https://github.com/karailker/awesome-seo-geo-aio-aeo
