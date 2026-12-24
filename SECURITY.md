# Security Policy

## Reporting a vulnerability

Do not open a public GitHub issue for security vulnerabilities or leaked credentials.
Report issues privately via GitHub Security Advisories on `karailker/awesome-seo-geo-aio-aeo`.

## Write-tool and credential policy

- **Read-only by default:** Audit commands only read data. External write tools (`google_gsc_submit_sitemap`, `yandex_webmaster_add_sitemap`, `bing_submit_url`) require an approved `action_proposal` in SQLite with a matching SHA-256 payload hash, enforced by `hooks/scripts/validate-approval.mjs` and inside each write server.
- **No secrets in the repo or database:** API keys, OAuth tokens, and service-account JSON files stay outside the repository (mode `600`) and are never stored in SQLite, logs, or fixtures.
- **Crawler safety:** The crawler respects `robots.txt` on every hop, enforces a per-host rate limit, sends an identifiable `User-Agent`, and caps URLs (default 500).
- **CI secret scanning:** Every push and pull request runs `gitleaks` over the repository history.
