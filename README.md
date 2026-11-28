# aik

<p align="center"><img src="assets/monogram.svg" width="72" height="72" alt="aik monogram"/></p>

aik reads a team's or a person's material — code, documents, meeting transcripts, pull requests — and keeps a short knowledge base current. Every statement cites the line it came from; gaps become questions, not guesses. It works in the chat of [Cursor](https://cursor.com), [Claude Code](https://code.claude.com), [OpenAI Codex](https://learn.chatgpt.com) and [Google Antigravity](https://antigravity.google/) for technical and non-technical people: software teams, operations, policy, finance, HR, healthcare, manufacturing, and other fields; team workspaces or one person’s folder.

You need Node 18.17+, git, one of those chat tools, and a Mac, Linux, or WSL. Status: working draft, v0.19.0. [What is and is not built](docs/status.md)

```mermaid
flowchart LR
  Material[Code, docs, transcripts] --> Add["add"]
  Add --> Workspace[(Workspace)]
  Workspace --> Learn[learn]
  Workspace --> Ask[ask]
  Workspace --> Prepare[prepare]
  Workspace --> Check[check]
  Learn --> Share[share]
  Ask --> Share
  Prepare --> Share
  Check --> Share
```

The terminal installs, registers workspaces, and imports. **A chat tool is required for catch-up:** type `/aik` or `/aik-<word>` in its chat from any folder, not in the terminal.

## Get started

> Everything you import is committed to the workspace repository: check your company's policy first.

1. **Install once** — [more options](docs/install.md). Installs `/aik` and `/aik-<verb>` for each chat tool found on your machine (Cursor always; Claude Code, Codex and Antigravity when their folder exists, see [chat commands](#chat-commands)).

   ```bash
   git clone https://github.com/chauthehienp3c1/aik.git ~/aik && bash ~/aik/bin/install
   aik --version
   ```

   Curl alternative: `main/install.sh` on GitHub (see [install.md](docs/install.md)).

2. **Create or register a workspace**

   ```bash
   aik init my-team-aik --team "My Team"
   aik init ops-kb --profile general --field "operations policy" --audience team
   git clone <workspace URL> my-team-aik && aik add my-team-aik
   ```

   `--team` is optional (derived from the name). `--profile` is `software` (default) or `general`; `--audience` is `team` or `individual`; `--field` is free text for non-software work.

3. **Bring material in**

   ```bash
   aik ingest folder ~/exports
   aik ingest repo ~/code/api git@github.com:org/web.git
   ```

   In your chat (not the terminal), with a spot-check:

   ```text
   /aik add
   ```

4. **Catch up and ask** — in your chat (not the terminal):

   ```text
   /aik learn
   how does this process work?
   ```

   Plain questions work too; `/aik` routes them (default: **ask**).

5. **Update the engine**

   ```bash
   aik update
   aik update -f|--force   # overwrite aik globals and every engine-managed workspace file (no backup)
   aik update --release
   aik update --to vX.Y.Z
   ```

   `aik status` and `aik help` when lost.

## Chat commands

aik installs the same `/aik` and `/aik-<verb>` commands for each tool. Each one is written only where that tool's folder already exists, except Cursor, which is always set up:

| Tool | Commands folder | Written when |
|---|---|---|
| Cursor | `~/.cursor/skills/` | always |
| Claude Code | `~/.claude/skills/` | `~/.claude` exists |
| OpenAI Codex | `~/.agents/skills/` | the Codex home (`$CODEX_HOME` or `~/.codex`) exists |
| Google Antigravity | `~/.gemini/config/skills/` | `~/.gemini` exists |

The commands run on your own machine. Remote and cloud agents do not get them. They are checked by automated tests; they have not yet been run end to end in each tool (see [status](docs/status.md)).

## Cheatsheet — chat

Type `/aik`, a plain sentence (`/aik is the refund policy page still right?`), or `/aik-<word>`. Seven everyday words (menus in **bold**):

| Word | One line | Menu |
|---|---|---|
| **add** | Register sources; confirms before writing | Same as `/aik-ingest` |
| **learn** | Catch up on the material | Get oriented · Explore questions · Document the code (*software* only) |
| **ask** | Answer from sources with citations | — |
| **prepare** | Get ready to start work | Shorten material · Prepare me to start |
| **check** | Compare, verify, refresh, or list disagreements | Compare a change · Second opinion on a page · Update stale pages · List disagreements |
| **handover** | Record what you can explain; sign in a terminal | Hidden when `knowledge.audience` is `individual` |
| **share** | Preview or publish a one-way copy | Markdown copy · Site preview · Confluence; deploying stays your step |

**Advanced names** (same jobs): `/aik-ingest` · `/aik-onboard` · `/aik-explore` · `/aik-learn-code` · `/aik-shape` · `/aik-brief` · `/aik-check-change` · `/aik-verify` · `/aik-refresh` · `/aik-reconcile` · `/aik-own` · `/aik-publish`

## Cheatsheet — terminal

Grouped like `aik help` (workspace verbs run on the workspace you are in, or name it with `--ws` / `AIK_WORKSPACE`):

| Group | Command | One line |
|---|---|---|
| Set up | `aik init <name> [--team …] [--profile …] [--audience …] [--field …]` | New workspace |
| | `aik status` | Where you are; the one next step |
| | `aik doctor [--require-sources]` | Check workspace and tools |
| Bring in | `aik ingest <item> …` | Mixed folders, files, URLs, repos |
| | `aik ingest folder [dir]` | `.md` `.pdf` `.vtt` `.txt` batch |
| | `aik ingest repo <repo> …` | Register code clones or git URLs |
| | `aik adapters [set\|remove]` | Optional automatic fetch adapters |
| Everyday | `aik resolve --intent "<text>"` | Map plain text to a verb (read-only) |
| On workspace | `aik sync [--pull]` | Refresh registered clones |
| | `aik stale` | Pages out of date vs sources |
| | `aik lint` | Citations, links, diagrams, secrets |
| | `aik index` / `aik search "…"` / `aik coverage` | Search index and coverage |
| | `aik banners` | Review banners under each page title |
| | `aik findings list` / `aik findings decide …` | Open disagreements; decide in terminal |
| | `aik work …` / `aik work approve …` | Work artifacts |
| | `aik own due` / `aik own sign` | Handover notes; sign in terminal |
| | `aik review <page>` | Record that you reviewed a page |
| | `aik publish markdown\|site\|confluence` | One-way export |
| | `aik sign <dir>` / `aik verify <dir>` | Provenance on a publish folder |
| | `aik explore` / `aik run <script>` | Scripts via verb or `run` |
| Which workspace | `aik use [<name>\|--clear]` | Default workspace for this folder |
| | `aik resolve [--json]` | Which workspace would run |
| | `aik list` / `aik add` / `aik remove` | Registered workspaces |
| More | `aik update` / `-f|--force` / `--release` / `--to vX.Y.Z` | Engine, chat commands, workspaces |
| | `aik upgrade <dir>` | One workspace engine bump |
| | `aik uninstall` | Remove install; keep workspaces |
| | `aik --version` | Installed engine version |

> A GitHub Pages site is public on most plans, even for a private repository.

## Works for any field

In `aik.config.yaml`, optional `knowledge.profile` is `software` (default) or `general`; `knowledge.field` names the domain (for example retail banking operations); `knowledge.audience` is `team` or `individual` (individual hides **handover** on the front door). Software workspaces use service templates and code learn; general ones use process, policy, and obligation templates. Templates are optional; roles are inferred, not configured. See [examples/demo-workspace](examples/demo-workspace) (fictional pizza software) and [examples/general-demo](examples/general-demo) (fictional retail banking operations).

## License

Licensed under the [Apache License, Version 2.0](LICENSE). Contributions: [CONTRIBUTING.md](CONTRIBUTING.md). [CLA.md](CLA.md) applies to substantive contributions.

More detail: [docs/](docs/).