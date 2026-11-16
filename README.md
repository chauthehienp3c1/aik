# aik

You have joined a team, or maintain one, with a lot of code, documents, pull requests and recordings. aik reads them and keeps a short, checkable knowledge base up to date: an orientation, a system map, a glossary, a reading path for each role, and a list of where documents and code disagree. Every statement cites the line it came from. What nobody could find out is a question, not a guess.

Four terms:

- A **workspace** is a team's knowledge-base folder, a git repository, named `<team>-aik` by convention (for example `pebble-aik`). This repository, `aik`, is the engine; each team has its own workspace.
- A **source** is one thing brought in: a code repo, a document, a transcript.
- A **page** is a short Markdown file under `kb/`.
- A **finding** is a place where two sources disagree, left for a person to decide.

```mermaid
flowchart LR
  M[Code, docs, transcripts] -->|aik ingest| W[(Workspace)]
  W -->|/aik-onboard in Cursor| P[Pages and findings]
  P --> R[Read, ask, publish]
```

The terminal sets up and imports. **Cursor is required for the catch-up part**: catch-up is `/aik-...` in Cursor chat, not the terminal.

When you hand over something AI helped write, `/aik-own` in Cursor chat asks a few questions and records your answers. AI generated it; the human owner is accountable for understanding it, validating it, and being able to explain it.

You need:

- Node 18.17+ and git
- [Cursor](https://cursor.com)
- Mac, Linux or WSL

Status: working draft, v0.10.0. [What is and is not built](docs/status.md)

## Get started

A workspace does not need to hold any knowledge before you start. `aik init` or `aik add` creates the folders; `aik ingest` brings in your team's material; `/aik-onboard` in Cursor writes the pages. The pages under `kb/` are what aik produces; the workspace is where they live, next to the imported sources.

| Your situation | Command |
|---|---|
| **A** Your team already has a `<team>-aik` repository | `git clone <url> <dir>` (anywhere, even beside your other repositories) then `aik add <dir>`. If it already has pages, read them; you may not need to import anything. |
| **B** Your team has no workspace yet | `aik init <team>-aik --team "Team"`, then import and onboard (steps 3 to 5 below). |
| **C** You created an empty GitHub repository for it | `git clone <url> <dir>` then `aik add <dir>` (`aik` scaffolds in place), then steps 3 to 5 below. |

Pebble Pizza below is a made-up team; replace `pebble` with your team's name.

## You have just joined Pebble Pizza as a solution designer

> Everything you import is committed to the team's workspace repository: check your company's policy first.

1. **Install, once**

   ```bash
   curl -fsSL https://raw.githubusercontent.com/chauthehienp3c1/aik/v0.10.0/install.sh | bash
   aik --version
   ```

   This also installs `/aik` and one `/aik-<verb>` command per verb for Cursor, which work from any folder.

2. **Get the workspace**

   ```bash
   git clone <pebble-aik URL> pebble-aik
   aik add pebble-aik
   aik status
   ```

   No need to `cd` into it or open it in Cursor: aik finds it from any folder ([how](#work-from-any-folder)). Skip steps 3 and 4 if sources are already imported.

3. **Gather the material**

   ```bash
   git clone <code repo URL> ~/code/pebble-api
   ```

   Put everything else in one folder, `~/pebble-material`:

   | You have | Save it as |
   |---|---|
   | Confluence pages | PDF |
   | OneDrive files | PDF or Markdown |
   | A meeting | its transcript, `.vtt` (a recording alone is not enough) |

   [How to get each](docs/sources.md)

4. **Import**

   ```bash
   aik ingest repo ~/code/pebble-api --id pebble-api
   aik ingest folder ~/pebble-material
   ```

   One line per file: `added` or `skipped`. Text under `sources/normalized/`; not summarised yet.

   | File | Result | What to do |
   |---|---|---|
   | `.pptx` slides | skipped | Save them as PDF |
   | `.mp4` recording | skipped | Bring the transcript |
   | A file holding a key | refused | Delete the key from the file, then import again |

5. **Onboard, in Cursor**

   Open any folder in Cursor (your folder of repositories is fine). Then, in Cursor chat (not the terminal):

   ```text
   /aik-onboard
   ```

   Answer its five questions in one message (role: solution designer). Say "continue" after each stage. With several workspaces on this machine, add the name: `/aik-onboard @pebble`.

6. **What you get**

   ```text
   kb/orientation.md            read first, ten minutes
   kb/system/map.md             the parts and how they connect
   kb/glossary.md               the team's words
   roles/solution-designer.md   your reading path
   kb/open-questions.md         what nobody could find out, and who to ask
   kb/doc-vs-code.md            where documents and code disagree
   ```

   Draft pages; each banner says what was checked. From the [demo](examples/demo-workspace/kb/orientation.md):

   > Kitchen tickets are published to the `kitchen-tickets` queue, and the kitchen display app consumes it. [^3]

   `[^3]` is `[pebble-api@2d462c2] src/kitchen/tickets.ts:1-2`.

   Finding F-0004: the design draft says tickets use a WebSocket; the code publishes to a queue.

7. **Ask**

   In Cursor chat (not the terminal):

   ```text
   /aik-ask
   how does a kitchen ticket reach the display?
   ```

   Not sure what to ask? In Cursor chat (not the terminal):

   ```text
   /aik-explore
   ```

   [Details](docs/explore.md)

8. **Lost?**

   ```bash
   aik status
   aik help
   ```

   `aik help` lists every command.

## Later

1. **The code moved**

   ```bash
   git -C ~/code/pebble-api pull
   aik sync
   ```

   Then, in Cursor chat (not the terminal):

   ```text
   /aik-refresh
   ```

   [Details](docs/refresh.md)

2. **Share a copy**

   Markdown files:

   ```bash
   aik publish markdown
   ```

   A website:

   ```bash
   aik publish pages
   ```

   > A GitHub Pages site is public on most plans, even for a private repository.

3. **New release**

   ```bash
   aik self-update
   ```

   Then, in each workspace:

   ```bash
   aik upgrade
   ```

   [Details](docs/upgrading.md)

## Work from any folder

Open the folder that holds all your repositories, or use the Agents Window: the workspace is one repository among them, and every `/aik-...` command and `aik <verb>` finds it. The installer and `aik self-update` put one `/aik-<verb>` command per verb in `~/.cursor/skills/`; each finds your workspace and follows its own `.aik/skills/<verb>/SKILL.md`.

The workspace is picked in this order, stopping at the first step that gives exactly one:

1. **Named:** `--ws <name>`, `AIK_WORKSPACE=<name>`, or `@pebble` or `pebble:` first in a chat command (the name, without `-aik`, or the team; any case)
2. **Where you are:** the folder or open file is inside a workspace
3. **Under this folder:** exactly one registered workspace is below it
4. **Your default:** saved with `aik use <name>`; it applies below that folder
5. **The only one** on this machine

Otherwise Cursor shows a question card; a terminal asks, or lists the choices and stops. [Details](docs/reference.md#choosing-a-workspace)

**Limits.** Remote and cloud agents get no machine-wide skills; they read `AGENTS.md`, which names each verb's file under `.aik/skills/`.

**Existing workspaces** keep working until `aik upgrade` moves their skills to `.aik/skills/`; `aik status` and `aik doctor` flag the old copies. Updating from 0.9.x: run `aik self-update` twice. [Details](docs/upgrading.md)

## Connect sources automatically (optional)

> Make the `<team>-aik` repository private before fetching automatically: what is fetched becomes text in git.

Manual import is the default. Optionally aik fetches Confluence, OneDrive, GitHub pull requests, or a team skill for Rally and recorded meetings.

1. **Nothing switches on for you.** `aik init` asks; the default is no. To skip, press Enter or pass `--adapters manual`. `AIK_INSTALL_POLICY=never` removes the questions.
2. **Every connector is its own yes.** Aik shows what it is, then `[y/N]`. A yes adds `.cursor/mcp.json` (not committed). No "all".
3. **Look, or change your mind**

   ```bash
   aik adapters
   aik adapters remove confluence
   ```

4. **Add your team's own.** Put a skill in `adapters/<name>/` whose `SKILL.md` says `provides: docs.fetch` (never inside `.aik/`). Then run `aik adapters set confluence skill:<name>` and open a pull request: the choice is committed.
5. **Keep a choice to yourself.** Add `--personal`, or set `AIK_ADAPTER_CONFLUENCE`. It stays on your machine in `.aik/local.yaml`, which is git-ignored.
6. **Protect the choice.** Put your team in `.github/CODEOWNERS` and turn on "Require review from Code Owners" for the default branch.

[What each provider must offer, the pinned connectors, the safety rules](engine/adapters/README.md)

More: [reference](docs/reference.md), [install and removal](docs/install.md).

Licensed under the [Apache License 2.0](LICENSE).
