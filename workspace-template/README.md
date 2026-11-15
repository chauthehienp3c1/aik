# {{team}} knowledge base (`{{name}}`)

What the {{team}} team builds and why, so you can catch up without reading everything. Every statement cites the line it came from. What nobody could find out is on the [open questions](kb/open-questions.md) list. A banner under each page's title says how far it has been checked.

Four terms:

- A **workspace** is this folder, a git repository.
- A **source** is one thing brought in: a code repo, a document, a transcript.
- A **page** is a short Markdown file under `kb/`.
- A **finding** is a place where two sources disagree, left for a person to decide.

The terminal brings material in. **Cursor is required for the catch-up part**: the `/atlas-...` commands are typed in Cursor chat.

[What is and is not built](.atlas/docs/status.md)

## Catch up

1. **Clone and open**

   ```bash
   git clone <this repository's URL>
   cd <its folder>
   ```

   Open the folder in [Cursor](https://cursor.com): File > Open Folder.

2. **Install atlas, once**, from [team-atlas](https://github.com/chauthehienp3c1/team-atlas). Then, in the folder:

   ```bash
   atlas status
   ```

   It shows where the workspace stands and the one next thing to do.

3. **Link your code clone.** Clone the team's code anywhere, then:

   ```bash
   atlas ingest locate <repo id from sources/manifest.yaml> <your clone>
   ```

4. **Onboard, in Cursor.** In Cursor chat (not the terminal):

   ```text
   /atlas-onboard
   ```

   Answer its five questions in one message (role, background, first task, time, where your clone is). Say "continue" after each stage.

5. **Read and ask.** Your path is a file in `roles/`: developer, tech-lead, solution-designer, ba-product, designer or qa. Then, in Cursor chat (not the terminal):

   ```text
   /atlas-ask
   ```

   Not sure what to ask? In Cursor chat (not the terminal):

   ```text
   /atlas-explore
   ```

   It plays a new joiner in your role and walks you through the answers. [How it works](.atlas/docs/explore.md)

No `atlas` command? Every `atlas <verb>` here is also `node scripts/<script>.mjs`. Three names differ: `atlas sync` is `sync-sources`, `atlas stale` is `check-stale`, `atlas lint` is `lint-kb`. The rest share their name.

## Add sources

> Everything you ingest is committed here: check your company's policy first.

1. **Put exports in one folder**, for example `sources/exports/` (never committed).
2. **Import the code:**

   ```bash
   atlas ingest repo ~/code/my-repo --id my-repo
   ```

3. **Import everything else:**

   ```bash
   atlas ingest folder
   ```

   Or name a folder: `atlas ingest folder <folder>`.

4. **Read the report.** It names what it skipped. A file it refuses (it holds a password) stays out until you remove the password from your original and add it again.

[Confluence, OneDrive, PRs, recorded meetings](.atlas/docs/sources.md)

## Connect sources automatically (optional)

> Make this repository private before fetching automatically: what is fetched becomes text in git.

Manual is the default: you export, then `atlas ingest folder`. Nothing is switched on or installed unless you say yes to that one connector.

1. **See what is chosen:**

   ```bash
   atlas adapters
   ```

   Each source shows its provider and who chose it: default, team or personal.

2. **Add a connector, one at a time.** Atlas shows its package, version, source, licence, what it reads and where it connects, then asks `[y/N]`. Skip it and nothing changes. `ATLAS_INSTALL_POLICY=never` removes the questions.

   ```bash
   atlas adapters set confluence connector:atlassian-remote
   ```

3. **Or write your team's own.** Put a skill in `adapters/<name>/` (never inside `.atlas/`) whose `SKILL.md` says `provides: docs.fetch`. Then run it and open a pull request, because the team's choice is committed:

   ```bash
   atlas adapters set confluence skill:<name>
   ```

4. **Protect the team's choice.** Put your team in `.github/CODEOWNERS`, then turn on "Require review from Code Owners" for the default branch.
5. **Keep a choice to yourself.** Add `--personal`: it goes in `.atlas/local.yaml`, which is git-ignored. To go back to manual:

   ```bash
   atlas adapters remove confluence
   ```

[The contract, the pinned connectors, safety](.atlas/adapters/README.md)

## Refresh

1. **Pull your clone**, if the team's code has moved:

   ```bash
   git -C <clone> pull
   ```

2. **Sync:**

   ```bash
   atlas sync
   ```

3. **Export again** anything it lists as `cannot`, then:

   ```bash
   atlas ingest folder
   ```

4. **Check the pages.** In Cursor chat (not the terminal):

   ```text
   /atlas-refresh
   ```

   Open a pull request for a teammate to review.

[Refresh in detail](.atlas/docs/refresh.md)

## Publish

> A GitHub Pages site is public on most plans, even for a private repository.

1. **Markdown files**, written to `_markdown/`:

   ```bash
   atlas publish markdown
   ```

2. **A website**, written to `_site/`:

   ```bash
   atlas publish pages
   ```

3. **Confluence.** This shows a plan; add `--apply` to send it:

   ```bash
   atlas publish confluence
   ```

[Templates, Confluence setup, safety](.atlas/docs/publishing.md)

## Everyday

```bash
atlas help
```

`atlas help` lists every command. More: [commands, the checks and what they cannot tell you, how the workspace is laid out, privacy](.atlas/docs/workspace.md)
