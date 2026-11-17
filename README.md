# aik

<p align="center"><img src="assets/monogram.svg" width="72" height="72" alt="aik monogram"/></p>

You have joined a team, or maintain one, with a lot of code, documents, pull requests and recordings. aik reads them and keeps a short, checkable knowledge base up to date: an orientation, a system map, a glossary, a reading path for each role, and a list of where documents and code disagree. Every statement cites the line it came from. What nobody could find out is a question, not a guess.

Four terms:

- A **workspace** is a team's knowledge-base folder (a git repository). Names like `pebble-aik` or `acme-workspace` are common, but any folder name works; `aik init <name> [--team "<Team>"]` derives the team from the name when `--team` is omitted (strips suffixes `-aik`, `-workspace`, `-kb`, `-knowledge` once). Examples: `aik init acme-aik` (team **Acme**), `aik init acme-workspace` (team **Acme**), `aik init knowledge-hub --team "Acme"` (free name; without `--team` the team would be **Knowledge Hub**). `--team` is optional but recommended when the name does not start with the team. This repository, `aik`, is the engine; each team has its own workspace.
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

When you hand over something AI helped write, `/aik-own` asks a few questions and records your answers. AI generated it; the human owner is accountable for understanding it, validating it, and being able to explain it.

You need Node 18.17+, git, [Cursor](https://cursor.com), and a Mac, Linux or WSL.

Status: working draft, v0.15.1. [What is and is not built](docs/status.md)

## You have just joined Pebble Pizza as a solution designer

> Everything you import is committed to the team's workspace repository: check your company's policy first.

1. **Install, once** — [install options](docs/install.md) (curl, `git clone` + `bin/install`, mirror, offline). Installs `/aik` and `/aik-<verb>` for Cursor.

   ```bash
   curl -fsSL https://raw.githubusercontent.com/chauthehienp3c1/aik/v0.15.1/install.sh | bash
   aik --version
   ```

2. **Get the workspace**

   ```bash
   git clone <pebble-aik URL> pebble-aik
   aik add pebble-aik
   aik status
   ```

   Clone it anywhere. Your team has none yet? `aik init pebble-aik --team "Pebble Pizza"` makes one. Started with an empty GitHub repository? Clone it and `aik add` it. You never need to `cd` into the workspace or open it in Cursor. If it already holds sources, skip steps 3 and 4.

3. **Gather the material**

   Code needs nothing: you give aik clone paths or git URLs. Everything else goes in one folder, `~/pebble-material`:

   | You have | Save it as |
   |---|---|
   | Confluence pages | PDF |
   | OneDrive files | PDF or Markdown |
   | A meeting | its transcript, `.vtt` (a recording alone is not enough) |

   [How to get each](docs/sources.md)

4. **Import**

   ```bash
   aik ingest repo ~/code/pebble-api ~/code/pebble-web git@github.com:pebble/ledger.git
   aik ingest folder ~/pebble-material
   ```

   Every repository is a local clone or a git URL, mixed freely, and gets its own name as id. A URL is cloned once under `~/.aik/repos/`, never into the workspace; git never asks for a password. One line per repository or file, and a failure stops no other (the exit status says so). Text lands under `sources/normalized/`, not summarised yet. A file aik cannot read is skipped with what to do instead (`.pptx`: save as PDF; `.mp4`: bring the transcript); one holding a key is refused.

   Or in Cursor chat (not the terminal), which also spot-checks what came in:

   ```text
   /aik-ingest ~/code/pebble-api https://github.com/pebble/pebble-web.git
   ```

5. **Onboard, from any folder**

   Any folder in Cursor will do, your folder of repositories included. In Cursor chat (not the terminal):

   ```text
   /aik-onboard
   ```

   Answer its one question card (role: solution designer; pick several roles if you have them). Say "continue" after each stage. With several workspaces on this machine, add the name: `/aik-onboard @pebble`.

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

7. **Ask and explore**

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

   `aik status` says the next thing to do; `aik help` lists every command.

## Everyday work

Type these in Cursor chat, from any folder; each follows the workspace's own copy of its skill.

| Command | Use it to |
|---|---|
| `/aik-learn` | write cited per-service pages (inbound/outbound, schedulers, erDiagram, flow links) and a service map from registered code (Spring first); `learn.mjs outline` groups facts for the agent |
| `/aik-shape` | cut a long requirement or story to one cited screen, with what was left out |
| `/aik-brief` | get what your role needs to start an approved story, cited |
| `/aik-check` | compare a change with the story's criteria and scope |
| `/aik-reconcile` | list where documents and code disagree; the team decides, only then is anything edited |
| `/aik-own` | explain what you hand over; your answers are recorded and signed |
| `/aik-refresh` | re-check the pages that went stale |
| `/aik-verify` | have a second agent check a page, statement by statement |
| `/aik-publish` | build a website preview of the knowledge base to look at; deploying stays your step |

Share a copy, from the terminal (`site` builds a Docusaurus site here to look at; `--deploy` publishes it only after you type the repository name):

```bash
aik publish markdown
aik publish site
```

> A GitHub Pages site is public on most plans, even for a private repository.

## Keep it current

1. **The code moved.** `aik sync` pulls clean registered clones (fast-forward only), warns and skips dirty ones; `--no-pull` records commits only. It lists stale pages; then run `/aik-refresh`. [Details](docs/refresh.md)
2. **A new release.** One command updates the engine, the Cursor commands and every workspace in `aik list`; commit when convenient. [Details](docs/upgrading.md) (HTTP/git fallback, `AIK_SRC_DIR`). Clone install: `bash ~/aik/bin/install` tracks **main** (commit-to-commit); curl or `bin/install vX.Y.Z` tracks **release tags**. Use `aik update --main` to switch back to main; `aik update --to vX.Y.Z` for a named release.

```bash
aik update              # same channel as install (main or release)
aik update --main       # follow ~/aik main (ff-only pull, then refresh)
```

## Several workspaces on one machine

`aik list` shows them. The workspace is picked in this order, stopping at the first step that gives exactly one:

1. **Named:** `--ws <name>`, `AIK_WORKSPACE=<name>`, or `@pebble` or `pebble:` as the first word of a chat command (registered name, short name with suffix `-aik`, `-workspace`, `-kb`, or `-knowledge` stripped once, or the team; whole, any case)
2. **Where you are:** the folder or open file is inside a workspace
3. **Under this folder:** exactly one registered workspace is below it
4. **Your default:** saved with `aik use <name>`; it applies below that folder
5. **The only one** on this machine

Otherwise Cursor shows a question card; a terminal asks, or lists the choices and stops. [Details](docs/reference.md#choosing-a-workspace)

## Limits

Remote and cloud agents get no machine-wide skills; they read `AGENTS.md`, which names each verb's file under `.aik/skills/`. The tests run aik's scripts, not the agents, and no real Cursor session has been driven end to end: [what is and is not verified](docs/status.md). Keyword search for `/aik-ask` uses `aik search` (FTS index maintained by `aik ingest` and `aik sync`; see [reference](docs/reference.md)). Fetching Confluence, OneDrive or pull requests automatically is optional and off until you say yes: [connect sources](docs/reference.md#connect-sources-automatically-optional).

More: [reference](docs/reference.md), [install and removal](docs/install.md).

Licensed under the [Apache License 2.0](LICENSE).
