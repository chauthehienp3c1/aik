# {{team}} knowledge base (`{{name}}`)

What the {{team}} team builds and why, kept in git. Every statement cites its source, and what nobody could find out is on the [open questions](kb/open-questions.md) list. A banner under each page's title says how far it has been checked.

[What is and is not built](.atlas/docs/status.md)

## Get started

1. `git clone` this repository and open the folder in [Cursor](https://cursor.com) (File > Open Folder).
2. In a terminal inside the folder, run `node scripts/doctor.mjs`: it should end with `0 failure(s)`.
3. Clone the team's code anywhere, then tell the workspace where: `node scripts/ingest.mjs locate <repo id from sources/manifest.yaml> <your clone>`.
4. In chat, type `/atlas-onboard` and answer its questions in one message.
5. Say "continue" after each stage it stops at.
6. Ask questions with `/atlas-ask`.

Pages saying "placeholder"? Add sources first, then run step 4.

## Add sources

> Everything you ingest is committed here: check your company's policy first.

1. In a terminal in the workspace folder, copy your files into `sources/exports/` (never committed).
2. In chat: `/atlas-ingest`, "the code is at `~/code/my-repo`".
3. Run `node scripts/ingest.mjs folder` for everything else.
4. Read its report: it names what it skipped and what it could not tell.
5. A file it refuses (it holds a password) stays out until you remove the password from your original and copy it again.

[Confluence, OneDrive, PRs, recorded meetings](.atlas/docs/sources.md)

## Refresh

1. If the team's code has moved, pull your clone: `git -C <clone> pull`.
2. Run `node scripts/sync-sources.mjs`.
3. Export again anything it lists as `cannot`, then `node scripts/ingest.mjs folder`.
4. In chat: `/atlas-refresh`.
5. Open a pull request for a teammate to review.

[Refresh in detail](.atlas/docs/refresh.md)

## Publish

> A GitHub Pages site is public on most plans, even for a private repository.

1. `node scripts/publish.mjs markdown` writes `_markdown/`.
2. `node scripts/publish.mjs pages` writes a site to `_site/`.
3. `node scripts/publish.mjs confluence` shows a plan; add `--apply` to send it.

[Templates, Confluence setup, safety](.atlas/docs/publishing.md)

## Everyday

[Commands, the checks and what they cannot tell you, how the workspace is laid out, privacy](.atlas/docs/workspace.md)
