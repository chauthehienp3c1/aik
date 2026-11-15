# team-atlas

A shared, checked knowledge base for a team, built with Cursor. Agents write short pages about how your system works. Every statement cites a source a script can check, and what nobody could find out is listed as a question.

This repository is only the engine. Each team's knowledge lives in its own workspace repository. Status: working draft (v0.5.0). [What is and is not built](docs/status.md).

You need Node 18.17+, git and [Cursor](https://cursor.com), on Mac, Linux or Windows with WSL.

## Install

1. Run once per machine:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/chauthehienp3c1/team-atlas/v0.5.0/install.sh | bash
   ```
2. If it asks you to add a line to your shell startup file, do that and open a new terminal.
3. Check: `atlas --version`.

[Details and removal](docs/install.md)

## Onboard to a team

> Everything you ingest is committed to the team's workspace repository: check your company's policy first.

1. Your team already has a workspace? `git clone <its URL>`, then `atlas add <folder>`.
2. If not: `atlas init pebble-atlas --team "Pebble Pizza"`, then commit and push it to a new shared repository.
3. In Cursor: File > Open Folder, and choose the workspace.
4. Add your sources (next section), code first.
5. In chat, type `/atlas-onboard`, answer its questions in one message, and say "continue" after each stage.
6. Ask questions with `/atlas-ask`. Open a pull request for a teammate to review.

## Add your sources

1. In a terminal in the workspace folder, copy your files into `sources/exports/` (never committed).
2. For the code, in chat: `/atlas-ingest`, "the code is at `~/code/my-repo`". Or run `node scripts/ingest.mjs repo ~/code/my-repo --id my-repo`.
3. Run `node scripts/ingest.mjs folder` for everything else.
4. Read its report: it names what it skipped and what it could not tell.
5. A file it refuses (it holds a password) stays out until you remove the password from your original and copy it again.

[Confluence, OneDrive, PRs, recorded meetings: how to get each in](docs/sources.md)

## Refresh

1. If the team's code has moved, pull your clone: `git -C <clone> pull`.
2. Run `node scripts/sync-sources.mjs`.
3. Export again anything it lists as `cannot`, then `node scripts/ingest.mjs folder`.
4. In chat: `/atlas-refresh`.
5. Open a pull request for a teammate to review.

[Refresh in detail](docs/refresh.md)

## Publish

> A GitHub Pages site is public on most plans, even for a private repository.

1. `node scripts/publish.mjs markdown` writes `_markdown/`.
2. `node scripts/publish.mjs pages` writes a site to `_site/`.
3. `node scripts/publish.mjs confluence` shows a plan; add `--apply` to send it.

[Templates, Confluence setup, safety](docs/publishing.md)

## Later

1. New release: `atlas self-update`, then `atlas upgrade <workspace folder>` ([details](docs/upgrading.md)).
2. How it works and what is in this repository: [reference](docs/reference.md).

Licensed under the [Apache License 2.0](LICENSE).
