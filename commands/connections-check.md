---
description: Check every awesome-seo connection: which servers run and which credentials they can see. Read-only. Shows the variable name and where to set it when one is missing. Never prints values.
argument-hint: ""
---

Check the connections for this project. Read-only. Do not call any write tool. Rules and setup: `${CLAUDE_PLUGIN_ROOT}/docs/CREDENTIALS.md`.

1. Call each server's health tool: `mcp__plugin_awesome-seo_google__google_health`, `mcp__plugin_awesome-seo_bing__bing_health`, `mcp__plugin_awesome-seo_yandex__yandex_health`, `mcp__plugin_awesome-seo_performance__performance_health`, `mcp__plugin_awesome-seo_crawl__crawl_health`. Health output never contains secret values; report only the true and false flags.
2. Run `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo auth status` in the project folder. It asks each service whether it accepts what is set (`ok`, `missing`, `rejected`, `expired`, `unreachable`, `unverified`, `invalid`) and prints no values. Make one table: server, status (running or not), each credential with true or false, and the live result.
3. For anything missing, rejected, expired or invalid, give the variable name and the command that fixes it: `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo auth login <service>`, run by the user in their own terminal (not in this chat and not with `!`), then `/reload-plugins`. Google needs only one of its two variables. Do not run `login`, `logout` or `setup` yourself. Do not give values.
4. If a server is not running, say so and suggest `/reload-plugins` or restarting Claude Code. Do not claim it is unconfigured.
5. If a server reports a credential as true but its tool later returns AUTH_MISSING or PERMISSION_DENIED, say the key is set but not accepted, and point to the setup section for that service.

Language: write the report in English. If the user asks for another language, write the prose in that language and keep field names, ids, file names and quoted tool output unchanged.
