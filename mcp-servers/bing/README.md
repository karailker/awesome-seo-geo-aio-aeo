# @karailker/awesome-seo-mcp-bing

MCP server for Bing Webmaster. Part of the awesome-seo Claude Code plugin (MIT).

## Run

```bash
npx -y @karailker/awesome-seo-mcp-bing
```

If a fresh install says "No matching version found", retry with `npx -y --prefer-online @karailker/awesome-seo-mcp-bing`.

## Tools

- `bing_search_stats`
- `bing_page_stats`
- `bing_url_info`
- `bing_inbound_links`
- `bing_submit_url (write, approval gate)`

Every server also has `bing_health` and `bing_capabilities`.

## Credentials

Read from environment variables, never from this package: BING_WEBMASTER_API_KEY. Keep key files and token files outside the repository, with mode 600.

## More

Repository, setup, and the approval gate for write tools: https://github.com/karailker/awesome-seo-geo-aio-aeo
