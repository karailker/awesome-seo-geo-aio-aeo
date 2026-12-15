---
description: Check that this machine and project are ready to run audits. Changes nothing.
argument-hint: ""
---

Check readiness. Change nothing and install nothing.

1. Run `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo doctor`. It prints JSON with `node`, `uv`, `chrome` and `dataDir` (each `ok` or `missing`) and `installGuidance`, one line per missing item with the install command for this operating system. Node must be 22.18 or newer, uv runs the crawler, Chrome is needed for rendering and local Lighthouse, and the data folder must be writable. Show the guidance lines as printed. Change nothing and install nothing.
2. Do what `/connections-check` does.
3. Say whether `awesome-seo.json` exists and, if so, whether `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo config` accepts it.
4. Report each item as ok or missing, with what stops working when it is missing. Never print secret values.

Language: write the report in English. If the user asks for another language, write the prose in that language and keep field names, ids, file names and quoted tool output unchanged.
