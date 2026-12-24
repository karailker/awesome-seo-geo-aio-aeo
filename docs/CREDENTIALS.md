# Credentials

## Connect, renew and remove

Run these in your own terminal, in the project folder. Not in the Claude Code chat, and not with `!`: keys are typed at a hidden prompt, so the commands refuse to run without a real terminal.

```bash
npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo auth setup            # walk through every service; run again at any time
npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo auth status           # what is set and whether the service accepts it; prints no values
npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo auth login <service>  # first sign-in, or renew one that expired
npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo auth logout <service> # remove it (a Google sign-in is also revoked)
```

Services: `google`, `yandex`, `bing`, `pagespeed`, `crux`, `shopify`, `crawler`. A new key or token is checked with the service before it replaces the old one. `login` writes to the project's `.env` (mode 600, other lines kept) and refuses if the folder is a git repository that does not ignore `.env`. After a change, run `/reload-plugins`. Once a project has a `.env`, the servers no longer see these names from your shell, so the first write lists the ones that are exported but not in the file.

You can still edit `.env` by hand; the rest of this page says what goes in it.

The plugin's MCP servers read the project's `.env` file directly. The plugin sets `AWESOME_SEO_ENV_FILE` to `${CLAUDE_PROJECT_DIR}/.env`, and each server loads the variables it uses from that file at startup. Three rules follow:

1. Put a project's credentials in its own `.env`, mode 600, gitignored. `auth login` creates it; by hand, use the names in the table below (`.env.example` in this repository lists them).
2. The project file takes precedence over exported shell variables, so one site's `.env` never uses another site's keys. You do not need `~/.bashrc` exports for plugin credentials.
3. Check with `/connections-check` after any change. It shows only true or false per credential. A warning is printed if the `.env` is readable by others.

Key files can be given as a path relative to the project (for example `./keys/sa.json`) or with `~/`.

## Variables

| Server | Variable | What it is | Where it comes from |
|---|---|---|---|
| google | `GOOGLE_SERVICE_ACCOUNT_KEY_FILE` | Path to a service account JSON key | Google Cloud console, IAM, service account, Keys |
| google | `GOOGLE_IMPERSONATE_SERVICE_ACCOUNT` | Instead of the key file, where key files are forbidden: the service account to act as | Written by `auth login google` |
| google | `GOOGLE_OAUTH_TOKEN_FILE` | Instead of the key file: your own sign-in, kept outside the project | Written by `auth login google` |
| google (Merchant) | `GOOGLE_MERCHANT_ACCOUNT_ID` | Numeric Merchant Center account ID | Merchant Center, account settings |
| bing | `BING_WEBMASTER_API_KEY` | Bing Webmaster API key | Bing Webmaster Tools, Settings, API Access |
| performance | `PAGESPEED_API_KEY` | PageSpeed Insights key | Google Cloud console, API key for PageSpeed Insights API |
| performance | `CRUX_API_KEY` | Chrome UX Report key (optional) | Google Cloud console: enable the Chrome UX Report API, create an API key restricted to it (the PageSpeed key can be shared if both APIs are allowed) |
| yandex | `YANDEX_WEBMASTER_TOKEN`, `YANDEX_METRICA_TOKEN`, `YANDEX_METRICA_COUNTER_ID` | Yandex OAuth token and Metrica counter (optional) | Yandex OAuth app; Metrica counter settings |
| crawl | `AWESOME_SEO_CONTACT_URL` | A page that describes your crawler; it goes into the User-Agent (optional, but set it before a large crawl) | Your own site or contact page |
| crawl | `CHROME_PATH` | Chrome binary used for `render=true` (optional) | `which google-chrome` |
| crawl | `AWESOME_SEO_CRAWL_SIGNATURE_HOST`, `..._INPUT`, `..._SIGNATURE` | Only for a Shopify store you own, when it rate-limits the crawler. Host is the exact domain; the other two are `Signature-Input` (the long value with `keyid=`) and `Signature`, in single quotes. Valid at most 3 months | Shopify admin, Online Store > Preferences > Crawler access > Create signature ([help page](https://help.shopify.com/en/manual/promoting-marketing/seo/crawling-your-store)) |

The Merchant tools use the same Google connection as Search Console and GA4. Set one of the three Google variables; a sign-in is used before impersonation, and impersonation before a key file.

## Turn on GA4, Yandex and Merchant Center

A key alone does not turn these three on. The audit also needs to know which property to read, from `awesome-seo.json` in the project folder. `awesome-seo config --init --origin <origin>` writes the file with the Search Console property; add the blocks you need:

```json
{
  "origin": "https://www.your-site.com",
  "gsc": { "property": "sc-domain:your-site.com" },
  "ga4": { "propertyId": "123456789" },
  "yandex": { "hostId": "https:www.your-site.com:443", "counterId": "12345678" },
  "merchant": { "accountId": "123456789" }
}
```

These are identifiers, not secrets. `gsc.property` defaults to the domain property `sc-domain:<host without www>`; if your Search Console property is a URL prefix, set it to that exact URL, such as `https://www.your-site.com/`. `bing.site` defaults to `<origin>/`. `awesome-seo config` shows which sources are on and why the others are off.

## Google: set up with gcloud (recommended)

Install the [gcloud CLI](https://cloud.google.com/sdk/docs/install), run `auth login google` and choose 1. No steps in the Cloud console are needed. Each command that changes something is shown first and runs only after `y`:

1. `gcloud auth login`, if gcloud has no account yet.
2. Enable the Search Console, Analytics Data, Merchant, PageSpeed Insights, Chrome UX Report, IAM Credentials and API Keys APIs.
3. Create the service account `awesome-seo` in the project you name.
4. Create a key file for it in `~/.config/awesome-seo/` (mode 600). If your organization forbids key files, you are instead given `roles/iam.serviceAccountTokenCreator` on the account, and the plugin acts as it through `gcloud auth application-default login`. That sign-in can reach everything your account can in Google Cloud, so prefer the key file where it is allowed.
5. Create one API key restricted to PageSpeed and CrUX, unless both are already set.

If a key you already use can see your properties, you are offered to keep it, and no new account is made. This matters because a newly made service account is sometimes not accepted as a user for some hours ("cannot be found", "doesn't match a Google Account"); in that case wait, or keep using an account that already works.

One thing stays manual, because Google has no command for it: add the service account's email as a user in Search Console, GA4 and Merchant Center (step 3 of the next section). `auth logout google` offers to delete the key in Google Cloud. A key does not expire by itself, so delete it when you stop using it.

## Google: sign in with your own account (OAuth)

Use this instead of a service account when you would rather not add a service account to each property.

1. In Google Cloud: enable the Search Console API, Google Analytics Data API and Merchant API, then configure the OAuth consent screen.
2. APIs & Services, Credentials, Create credentials, OAuth client ID, application type **Desktop app**. Download the JSON and keep it outside the repository.
3. Run `auth login google`, choose 3, and give the file's path. Open the printed address in a browser on the same computer and allow the access.

The sign-in is stored in `~/.config/awesome-seo/` (mode 600), one file per project, so each project can use another account. It asks for read access to Search Console and Analytics, and for the Merchant Center scope (Google has no read-only one). Add `--write` to also allow sitemap submission, which still needs an approved proposal.

While the consent screen is external and in "Testing", Google ends the sign-in after 7 days ([Google's note](https://developers.google.com/identity/protocols/oauth2#expiration)). Publish the app, or run `auth login google` again.

## Yandex

With your own app from https://oauth.yandex.com (give it the Webmaster and Metrica permissions), `auth login yandex` shows a short code that you type on Yandex's page. It asks for the app's client ID and secret each time and does not keep the secret. Without an app, leave the client ID empty and paste the tokens.

## Google: service account by hand (Search Console, GA4, Merchant)

One service account covers Search Console, GA4 and Merchant.

1. Enable the APIs in the project: Search Console API, Google Analytics Data API, Merchant API, PageSpeed Insights API, Chrome UX Report API.
2. Create a key for the service account and save it outside the repository, mode 600.
3. Give the service account email access where the data is:
   - Search Console: add it as a user of the property (Settings, Users and permissions). Use the domain property if you have one.
   - GA4: add it as a viewer of the property.
   - Merchant Center: add it as a user of the account with read access.
4. Set `GOOGLE_SERVICE_ACCOUNT_KEY_FILE` to the key path. Google CLI (gcloud) is not required for the plugin. Do not register the service account in gcloud unless you need it for something else.

## Project launcher (optional, older setups)

The `.env` file is read by the servers themselves now, so a launcher is not needed. The launcher pattern is kept for reference: it loads `.env` in the shell, sets `GOOGLE_SERVICE_ACCOUNT_KEY_FILE` from the project's key path, unsets other sites' Yandex and CrUX variables, and starts Claude Code.

Start Claude Code from a real terminal, not from a non-interactive shell. Sessions started any other way use the shell's variables, which may belong to another site.

## Shell setup (not needed)

The servers read the project `.env`. Shell exports are only a fallback when a project has no `.env`.
