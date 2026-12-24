---
description: First-time setup of awesome-seo in this project: settings file, database and connection check.
argument-hint: "<origin>"
---

Set up awesome-seo for `$ARGUMENTS` in the current project. Stop and ask for the origin if it is missing.

1. If `awesome-seo.json` does not exist, run `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo config --init --origin <origin>`. Never overwrite an existing file. Then show `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo config`. To add a second site to a project that has a file, do not run `--init`: propose the `"sites"` form from "Several sites" in `${CLAUDE_PLUGIN_ROOT}/docs/AGENTS-AND-SKILLS.md`, keeping the existing entry unchanged, and write it only after the user agrees.
2. Database and site are created by the first `awesome-seo` command that takes `--origin`. You can still run `migrate` and `seed --origin <origin>` if you want the row before the first audit.
3. Do what `/connections-check` does. To connect accounts, ask the user to run `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo auth setup` in their own terminal in the project folder (not in this chat and not with `!`), then `/reload-plugins`. Details are in `${CLAUDE_PLUGIN_ROOT}/docs/CREDENTIALS.md`. Never ask the user to paste a secret into the chat, and never write one yourself.
4. Suggest `/site-check` next.

Language: write the report in English. If the user asks for another language, write the prose in that language and keep field names, ids, file names and quoted tool output unchanged.
