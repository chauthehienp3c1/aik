# {{team}} knowledge base (`{{name}}`)

What the {{team}} team builds and why, so you can catch up without reading everything. Every statement cites the line it came from. What nobody could find out is on the [open questions](kb/open-questions.md) list. A banner under each page's title says how far it has been checked.

Four terms:

- A **workspace** is this folder, a git repository.
- A **source** is one thing brought in: a code repo, a document, a transcript.
- A **page** is a short Markdown file under `kb/`.
- A **finding** is a place where two sources disagree, left for a person to decide.

The terminal brings material in. **Cursor is required for the catch-up part**: the `/aik-...` commands are typed in Cursor chat.

[What is and is not built](.aik/docs/status.md)

## Catch up

1. **Clone**

   ```bash
   git clone <this repository's URL>
   ```

   Clone it anywhere, even beside your other repositories. It need not be the folder open in [Cursor](https://cursor.com): `/aik-...` works from any folder.

2. **Install aik, once**, from [aik](https://github.com/chauthehienp3c1/aik). Then add the clone:

   ```bash
   aik add <its folder>
   aik status
   ```

   It shows where the workspace stands and the one next thing to do. Several workspaces? Add `--ws <name>`.

3. **Link your code clone.** Clone the team's code anywhere, then:

   ```bash
   aik ingest locate <repo id from sources/manifest.yaml> <your clone>
   ```

4. **Onboard, in Cursor.** In Cursor chat (not the terminal), from any folder:

   ```text
   /aik-onboard
   ```

   Several workspaces? `/aik-onboard @<name>`. Answer its one question card (roles, background, first task, time, your repos). Say "continue" after each stage.

5. **Read and ask.** Your path is a file in `roles/` (developer, tech-lead, product-owner, stakeholder, solution-designer, engineering-manager, ba-product, designer, qa, …). Then, in Cursor chat (not the terminal):

   ```text
   /aik-ask
   ```

   Not sure what to ask? In Cursor chat (not the terminal):

   ```text
   /aik-explore
   ```

   It plays a new joiner in your role and walks you through the answers. [How it works](.aik/docs/explore.md)

No `aik` command? Every `aik <verb>` here is also `node scripts/<script>.mjs`. Three names differ: `aik sync` is `sync-sources`, `aik stale` is `check-stale`, `aik lint` is `lint-kb`. The rest share their name.

## Add sources

> Everything you ingest is committed here: check your company's policy first.

1. **Put exports in one folder**, for example `sources/exports/` (never committed).
2. **Import the code** (paths or git URLs):

   ```bash
   aik ingest repo ~/code/api ~/code/web
   ```

3. **Import everything else:**

   ```bash
   aik ingest folder
   ```

   Or name a folder: `aik ingest folder <folder>`.

4. **Read the report.** It names what it skipped. A file it refuses (it holds a password) stays out until you remove the password from your original and add it again.

[Confluence, OneDrive, PRs, recorded meetings](.aik/docs/sources.md)

## Connect sources automatically (optional)

> Make this repository private before fetching automatically: what is fetched becomes text in git.

Manual is the default: you export, then `aik ingest folder`. Nothing is switched on or installed unless you say yes to that one connector.

1. **See what is chosen:**

   ```bash
   aik adapters
   ```

   Each source shows its provider and who chose it: default, team or personal.

2. **Add a connector, one at a time.** Aik shows its package, version, source, licence, what it reads and where it connects, then asks `[y/N]`. Skip it and nothing changes. `AIK_INSTALL_POLICY=never` removes the questions.

   ```bash
   aik adapters set confluence connector:atlassian-remote
   ```

3. **Or write your team's own.** Put a skill in `adapters/<name>/` (never inside `.aik/`) whose `SKILL.md` says `provides: docs.fetch`. Then run it and open a pull request, because the team's choice is committed:

   ```bash
   aik adapters set confluence skill:<name>
   ```

4. **Protect the team's choice.** Put your team in `.github/CODEOWNERS`, then turn on "Require review from Code Owners" for the default branch.
5. **Keep a choice to yourself.** Add `--personal`: it goes in `.aik/local.yaml`, which is git-ignored. To go back to manual:

   ```bash
   aik adapters remove confluence
   ```

[The contract, the pinned connectors, safety](.aik/adapters/README.md)

## Refresh

1. **Pull your clone**, if the team's code has moved:

   ```bash
   git -C <clone> pull
   ```

2. **Sync:**

   ```bash
   aik sync
   ```

3. **Export again** anything it lists as `cannot`, then:

   ```bash
   aik ingest folder
   ```

4. **Check the pages.** In Cursor chat (not the terminal):

   ```text
   /aik-refresh
   ```

   Open a pull request for a teammate to review.

[Refresh in detail](.aik/docs/refresh.md)

## Publish

> A GitHub Pages site is public on most plans, even for a private repository.

1. **Markdown files**, written to `_markdown/`:

   ```bash
   aik publish markdown
   ```

2. **A website** (Docusaurus, needs npm; `--deploy` asks first):

   ```bash
   aik publish site
   ```

3. **Confluence.** This shows a plan; add `--apply` to send it:

   ```bash
   aik publish confluence
   ```

[Templates, deploying, Confluence, safety](.aik/docs/publishing.md)

## Everyday

```bash
aik help
```

`aik help` lists every command. More: [commands, the checks and what they cannot tell you, how the workspace is laid out, privacy](.aik/docs/workspace.md)
