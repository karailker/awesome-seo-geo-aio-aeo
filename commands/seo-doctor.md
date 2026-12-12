---
description: Check that this machine and project are ready to run audits. Changes nothing.
argument-hint: ""
---

Check readiness. Change nothing and install nothing.

1. Run `node --version` (22.18 or newer), `uv --version` (the crawler needs it), and say whether a Chrome or Chromium binary exists (`CHROME_PATH`, or `command -v google-chrome chromium chromium-browser`); rendering and local Lighthouse need it. Also check that the project `data/` directory can be created and written. Install hints: Node from nodejs.org, uv from https://docs.astral.sh/uv/, Chrome from https://www.google.com/chrome/. Change nothing and install nothing.
2. Do what `/connections-check` does.
3. Say whether `awesome-seo.json` exists and, if so, whether `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo config` accepts it.
4. Report each item as ok or missing, with what stops working when it is missing. Never print secret values.

Language: write the report in English. If the user asks for another language, write the prose in that language and keep field names, ids, file names and quoted tool output unchanged.
