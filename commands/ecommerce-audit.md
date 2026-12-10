---
description: Merchant Center feed health for the connected account: product issues grouped by type, with affected products and URLs. Read-only.
argument-hint: "[account-id] (default: GOOGLE_MERCHANT_ACCOUNT_ID)"
---

Run the ecommerce feed audit for `$ARGUMENTS`. Read-only.

1. If no account ID is given and `GOOGLE_MERCHANT_ACCOUNT_ID` is not set, stop and ask for the numeric Merchant Center account ID.
2. Call `mcp__plugin_awesome-seo_google__google_merchant_list_product_issues` with `account` set when given, `page_size: 250` and `output_path: "merchant/issues-<UTC timestamp>.json"` (take the timestamp from `date -u +%Y%m%dT%H%M%SZ`; never write one from memory, and never overwrite an earlier file) (written under `data/`; the full result is saved there for `awesome-seo audit`, and the tool result itself caps the products listed per issue). Never retype the result; when Claude Code saved a large result to a file, use that file.
3. If the call returns an error, report it with its code and stop. `AUTH_EXPIRED` (the message says "Merchant API returned HTTP 401") means the service account is not registered for this Merchant Center account: add the service account email as a user in Merchant Center (Settings, then Users), with read access. `PERMISSION_DENIED` means the user exists without enough access. Do not guess issues.
4. Lead with free listings and Shopping ads: distinct disapproved products per reporting context (`disapprovedProductsByContext`, FREE_LISTINGS and SHOPPING_ADS first). Then mention separately the products disapproved only on ad surfaces (`rejectedOnlyOnAdSurfaces`: DEMAND_GEN_ADS, VIDEO_ADS and others; free listings are not affected). Then show the issue groups in order: code, severity, number of affected products (each product once per code), the reporting contexts it applies to, the `resolution` and `documentation` link, and up to 20 products with their title and link. A count for a code across contexts is not a count of products lost on free listings. Say how many products were read, and whether the result is partial. If the result has no destination data, say destinations are unknown.
5. Use the `merchant-feed-health` skill for the report wording. Mention the report path if one is written.

Language: write the report in English. If the user asks for another language, write the prose in that language and keep field names, ids, file names and quoted tool output unchanged.
