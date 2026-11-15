# {{team}} knowledge base (`{{name}}`)

What the {{team}} team builds and why, so you can catch up without reading everything. Every statement cites the line it came from, and what nobody could find out is on the [open questions](kb/open-questions.md) list. A banner under each page's title says how far it has been checked.

Four words. A **workspace** is this folder, a git repository. A **source** is one thing brought in: a code repo, a document, a transcript. A **page** is a short Markdown file under `kb/`. A **finding** is a place where two sources disagree, left for a person to decide.

The terminal brings material in. **Cursor is required for the catch-up part**: the `/atlas-...` commands are typed in Cursor chat. [What is and is not built](.atlas/docs/status.md)

## Catch up

1. `git clone` this repository, `cd` into it and open it in [Cursor](https://cursor.com) (File > Open Folder).
2. Install the `atlas` command once ([team-atlas](https://github.com/chauthehienp3c1/team-atlas)), then run `atlas status` here: where the workspace stands, and the one next thing to do.
3. Clone the team's code anywhere, then `atlas ingest locate <repo id from sources/manifest.yaml> <your clone>`.
4. In Cursor chat, type `/atlas-onboard` and answer its five questions in one message (role, background, first task, time, where your clone is). Say "continue" after each stage.
5. Read your path in `roles/` (developer, tech-lead, solution-designer, ba-product, designer, qa), then ask questions with `/atlas-ask`.

No `atlas` command? Every `atlas <verb>` here is also `node scripts/<script>.mjs`: `atlas sync` is `sync-sources`, `atlas stale` is `check-stale`, `atlas lint` is `lint-kb`, the rest share their name.

## Add sources

> Everything you ingest is committed here: check your company's policy first.

1. Put exports and downloads in one folder, for example `sources/exports/` (never committed).
2. For the code: `atlas ingest repo ~/code/my-repo --id my-repo`.
3. For everything else: `atlas ingest folder` (or `atlas ingest folder <folder>`).
4. Read its report: it names what it skipped, and a file it refuses (it holds a password) stays out until you remove the password from your original and add it again.

[Confluence, OneDrive, PRs, recorded meetings](.atlas/docs/sources.md)

## Refresh

1. If the team's code has moved, pull your clone: `git -C <clone> pull`.
2. Run `atlas sync`.
3. Export again anything it lists as `cannot`, then `atlas ingest folder`.
4. In Cursor chat: `/atlas-refresh`. Open a pull request for a teammate to review.

[Refresh in detail](.atlas/docs/refresh.md)

## Publish

> A GitHub Pages site is public on most plans, even for a private repository.

1. `atlas publish markdown` writes `_markdown/`.
2. `atlas publish pages` writes a site to `_site/`.
3. `atlas publish confluence` shows a plan; add `--apply` to send it.

[Templates, Confluence setup, safety](.atlas/docs/publishing.md)

## Everyday

`atlas help` lists every command. [Commands, the checks and what they cannot tell you, how the workspace is laid out, privacy](.atlas/docs/workspace.md)
