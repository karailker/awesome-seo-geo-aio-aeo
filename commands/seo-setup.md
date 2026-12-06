---
description: First-time setup of awesome-seo in this project: settings file, database and connection check.
argument-hint: "<origin>"
---

Set up awesome-seo for `$ARGUMENTS` in the current project. Stop and ask for the origin if it is missing.

1. If `awesome-seo.json` does not exist, run `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo config --init --origin <origin>`. Never overwrite an existing file. Then show `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo config`.
2. Run `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo migrate` and `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo seed --origin <origin>`.
3. Do what `/connections-check` does. For a missing credential, name the variable and point to `${CLAUDE_PLUGIN_ROOT}/docs/CREDENTIALS.md`. Never ask the user to paste a secret into the chat, and never write one yourself.
4. Suggest `/site-check` next.

Language: write the report in English. If the user asks for another language, write the prose in that language and keep field names, ids, file names and quoted tool output unchanged.
