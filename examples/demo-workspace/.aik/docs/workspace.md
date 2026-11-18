# Working in this workspace

Everyday commands, how the checks work, what is where. The steps for the main tasks are in the README; this is the reference. Not sure what to do next? `aik status`.

## I want to...

| I want to... | Do this |
|---|---|
| Ask how something works | **`/aik-ask`** (or just ask in a Cursor chat). It answers only from the sources, with citations, says so when the sources do not contain the answer (and records the question), and writes what it learned back as a new or updated page. |
| Not know what to ask | **`/aik-explore`**. It plays a curious newcomer in your role, proposes about ten questions this system raises, and answers them one at a time from the sources, citing each. [explore.md](explore.md). |
| Check a page independently | **`/aik-verify`**. A separate agent checks every statement and diagram element against the text it cites. The other skills run it before proposing changes. |
| Add sources | [sources.md](sources.md): `aik ingest folder`, or **`/aik-add`** in Cursor (same ingest skill; spot-check included). |
| Bring stale pages up to date | [refresh.md](refresh.md): `aik sync`, then **`/aik-refresh`**. |
| Publish a copy | [publishing.md](publishing.md): `aik publish markdown\|site\|confluence`. |
| Shorten a long requirement, epic, feature or story | **`/aik-shape`**. It writes a one-screen version in which every line quotes the original, lists what it left out, and files a finding if the original contradicts the code. You read it and approve it. |
| Start work on a story | **`/aik-brief`**. It generates the detail your role needs: what exists today (cited) and clearly labelled proposals. |
| Check a change against its story | **`/aik-check`**. A verdict per acceptance criterion, each citing the change or saying "no evidence", plus files outside the brief's scope. |
| Sync documents with what was built | **`/aik-reconcile`**. Lists every place two layers disagree as a finding; the team decides each one, then only what a decision says is wrong is updated. |
| Decide a finding or approve an artifact | In a terminal: `aik findings decide F-0001 ...` and `aik work approve work/<ID>/<kind>.md`. Agents cannot do either. |
| Fix or add a page by hand | Copy a template from `templates/`, fill the frontmatter, then run the three commands below. |
| Review someone's change | Every change is a pull request. Open the citations on a few statements and check they say what the page says, look at the page's review banner, check `CHANGELOG.md`. Then confirm pages you have checked: `aik review kb/<page>.md` (in a terminal; it asks you to type the page title). |

After any edit to `kb/`:

```bash
aik banners   # refreshes the review banner under each page title
aik index      # regenerates kb/index.md and the keyword search index (.aik/index.db)
aik search "…" # search sources and kb (uses the index when Node 22.5+)
aik lint       # citations, frontmatter, links, diagrams, secrets, index freshness
```

Ingests and refreshes are meant to go through a **pull request** that a current team member reviews. The agent prepares the branch; it does not push or merge unless you ask. CI runs lint on every pull request and a weekly freshness check.

## What the checks do and do not tell you

Three layers, each catching what the one before cannot:

| Layer | What it checks | What it cannot check |
|---|---|---|
| **Script** (`lint-kb`, runs on every pull request) | Every paragraph, list item, table row and code block has a citation. Each citation points at a real source, a real file (unedited since ingest), a line range, pull request or transcript time that exists, and a quote that appears word for word in the cited place; code citations exist at their commit (when a clone is registered). Every box and arrow in a diagram is named in a cited statement. No inferred statements (strict mode). Structure, links, secrets. | That the quote *supports* the sentence. That a source is itself right. |
| **Second agent** (`/aik-verify`) | An independent agent, given only the page and the cited text, judges each statement (supported / partly / not supported) and each diagram box and arrow. Anything not supported is removed or becomes a question. | It is a language model: it can misjudge a paraphrase in either direction. It checks nothing the page omits. |
| **Human** (`aik review`) | A teammate read the page and spot-checked it. The page then says who and when. | A person can also be wrong or in a hurry. Any later edit voids the review, shown in the banner. |

Residual risks: a paraphrase the second agent misjudges; a source that is itself wrong (the trust order and the findings register `kb/doc-vs-code.md` exist for this: the code is the evidence for what exists, and a difference is a finding for a person to decide); and everything the knowledge base simply leaves out. For work artifacts, see `WORKING-AGREEMENT.md`.

- `lint-kb` does **not** verify that a diagram renders (only `lint-kb --mermaid-cli`, with the Mermaid CLI installed, does).
- **In CI, code citations cannot be opened**, because the code repos are not checked out. `lint-kb` reports them as *unchecked* in its summary, never as passed; run `aik lint --require-checked` locally with your clones registered to resolve them.
- The **weekly check runs in CI where the team's code repos are not checked out**. It cannot see new commits in a repo until someone runs `aik sync`, so a quiet report is not proof nothing changed.

## How this workspace is laid out

```text
aik.config.yaml          engine version pin, roles, declared sources, publish settings    (yours)
kb/                        the knowledge base people read; index.md is generated           (yours)
roles/                     reading paths per role; links into kb/, no copied content       (yours)
work/<ID>/                 one folder per work item: slim artifacts, briefs, checks         (yours; update never touches it)
findings/                  one small file per mismatch; index.md is generated               (yours; update never touches it)
ownership/                 owners' answers about what they hand over; index.md is generated (yours; update never touches it)
publish/                   your site templates and the Confluence record                    (yours; update never touches it)
WORKING-AGREEMENT.md       one page: stages, tiers, budgets, who decides what              (ENGINE-MANAGED)
sources/manifest.yaml      each source: type, location, trust tier, commit/fetch date      (written by ingest)
sources/normalized/        every input converted to Markdown plus metadata                 (written by ingest)
sources/exports/           raw files; NOT in git (see below)
CHANGELOG.md               what changed in this team's knowledge                           (yours)
.github/workflows/         lint on PR, weekly freshness check                              (yours; edit freely)
.aik/skills/<verb>/        the instructions of each /aik-<verb> command (SKILL.md and companions)  (ENGINE-MANAGED)
AGENTS.md  templates/  scripts/  .aik/      ENGINE-MANAGED: replaced by `aik update`; do not edit
```

**Engine-managed files** are exactly those listed in `.aik/engine.lock.json`. If you edit one by hand, `aik update` saves your version under `.aik/backup/` (git-ignored) and replaces it. Team-specific agent guidance goes in `.cursor/rules/` (not managed). Do not keep an aik skill in `.cursor/skills/`: Cursor lists neither of two skills that share a folder name, so a nested `aik-onboard` would hide the machine-wide `/aik-onboard`. (Your own skills there, with other names, are fine.) The engine version this workspace is on is `engine_version` in `aik.config.yaml`. To move to a newer one, someone with the `aik` command (install it once per machine, see [aik](https://github.com/chauthehienp3c1/aik)) runs `aik update`; it leaves the changed engine files uncommitted in this repository, to commit when convenient (the team may review them as a pull request if it wants).

## Privacy and isolation

- **Raw exports are never committed.** Confluence, OneDrive and Rally exports often contain credentials, customer data or HR content, so `sources/exports/` is git-ignored; only the manifest and the normalized Markdown are committed. Read a normalized file before committing it, and remove anything that should not live in git.
- **Never copy secrets, credentials or personal data into `kb/`.** Say where they are configured instead. The linter catches common token shapes only.
- The skills read and write **only inside this workspace** (and read the code repos you point them at). Nothing flows from here into the engine repository or into other teams' workspaces.
- Your clone paths for the team's code repos and exported files are in `.aik/local.yaml`, which is git-ignored (it differs per machine).

## Commands

Run `aik <verb>` from the workspace, from any folder inside it, or from anywhere else on the machine (see "From another folder" below). It runs the chosen workspace's own script, so what it does matches the engine version that workspace is on. On a machine without the `aik` command, run the script directly: `node scripts/<script>.mjs`. Most verbs share their script's name; the others are `sync` (`sync-sources`), `stale` (`check-stale`), `lint` (`lint-kb`), `search` (`search`) and `banners` (`sync-status`). `aik run <script> [arguments]` runs any other script in `scripts/` (including `build-index` for kb-only regeneration).

| Command | What it does |
|---|---|
| `aik status` | Where the workspace stands (sources, pages, out of date, open findings) and the one next thing to do. Changes nothing |
| `aik doctor [--require-sources]` | Checks config, engine files, manifest, `.gitignore`, and the tools adapters need |
| `aik ingest folder [dir]` | Ingests every `.md`, `.pdf`, `.vtt`, `.txt` in a folder (default `sources/exports`) |
| `aik ingest repo <repo> [<repo> ...]` | Registers code repositories: each a local clone or a git URL, ids from the repository names (a URL is cloned under the aik home) |
| `aik ingest <type> <input> [--id <id>]` | Registers and normalizes one other source (`--help` for all adapters) |
| `aik ingest locate <id> <clone>` | Records where your clone of a code repo is |
| `aik sync [--no-pull]` | Brings sources up to date (pulls clean clones by default), then lists pages out of date |
| `aik stale [--format markdown\|json]` | Lists pages out of date relative to their sources |
| `aik publish markdown\|site\|confluence` | One-way copies of the pages; `site` builds a Docusaurus site here to look at, `site --deploy` publishes it to GitHub Pages after you confirm |
| `aik index [--check] [--full] [--status]` | Regenerates `kb/index.md` when needed; builds or updates `.aik/index.db` (keyword FTS over `sources/normalized/` and `kb/`; needs Node 22.5+ for the search index) |
| `aik search "<query>" [--limit N] [--json]` | Search hits with path, source, commit and line range (`aik ingest` / `aik sync` refresh the index unless `--no-index`) |
| `aik lint [--strict] [--require-checked] [--mermaid-cli]` | Lints the knowledge base, including citations |
| `aik banners [--check]` | Refreshes the review-status banner under each page title |
| `aik cite show\|find\|code ...` | Finds the exact lines, PR numbers and timestamps to cite |
| `aik run verify-packet <page>` / `aik run verify-stamp <page> --report ...` | Used by `/aik-verify` |
| `aik review <page>` | A person records that they reviewed a page (interactive terminal only) |
| `aik findings list\|new\|decide\|index` | Mismatches between two layers. `decide` is for a person at a terminal |
| `aik work new\|list\|approve` | Work artifacts. `approve` is for the owner at a terminal |
| `aik onboard status\|mark\|reset` | Where you are in `/aik-onboard` (stage reached, chunks done per role, whether the site preview was offered): `/aik-onboard` reads it to continue exactly there. Yours alone: `.aik/onboard/progress.json`, git-ignored |
| `aik use [<name>\|--clear]` | Saves, shows or removes the default workspace for the current folder and everything below it (kept in `~/.aik`, never in a repository) |
| `aik resolve [--json]` | Shows which workspace would be used from here, and how it was chosen. Changes nothing |

Each verb takes `--help`, which the script answers. There are no dependencies to install: scripts use only Node's standard library. Commands that need a person at a terminal (`review`, `findings decide`, `work approve`) refuse when run any other way, with or without `aik`.

## One writer at a time

Two agents (or an agent and you) writing to one workspace at once overwrite each other's reliability marks and findings. So every script that writes (`ingest` including `mark`, `findings new|index`, `build-index`, `index`, `sync-status`, `sync-sources`, `explore role|mode|add|move|mark|reset`, `work new|approve`, `own place|record|sign|index`, `adapters set|remove`, `review`, `verify-stamp`, `left-out`, and `aik update`/`aik upgrade`) takes `.aik/write.lock` first (the ones that ask you to confirm, `work approve`, `own sign`, `adapters set`, `findings decide` and `review`, take it only after you have confirmed, and check that what you were shown has not changed meanwhile) (git-ignored; it holds the pid, host, start time and command) and removes it when it ends, including on an error or Ctrl-C. A second writer is refused with `another aik command is writing to this workspace`, naming the holder and how long ago it started, and exits 1 without changing anything: tell whoever is working here, then run it again. A lock whose process is gone (same machine), or that is older than thirty minutes (no aik command writes that long, and a prompt waiting for you holds no lock), is taken over with a one-line notice. Reading never takes it: `status`, `lint`, `doctor`, `cite`, `findings list`, `check-stale`, `ingest scan`, `aik search`, `aik index --status`, `aik resolve` and every `--check` form work while someone else writes. `publish` writes only generated copies and is not locked. If you are sure nothing is running, delete `.aik/write.lock`.


## Creating a workspace (`aik init`)

Any folder name works: `aik init <name> [--team "<Team>"]`. When `--team` is omitted, the team is derived from the name (suffixes `-aik`, `-workspace`, `-kb`, `-knowledge` are stripped once). Examples: `aik init acme-aik` (team **Acme**), `aik init acme-workspace` (team **Acme**), `aik init knowledge-hub --team "Acme"` (without `--team` the team would be **Knowledge Hub**). Pass `--team` when the folder name does not start with the team.

## From another folder

Most people open a folder that holds many repositories, or use the Cursor Agents Window, and this workspace is one of them. You do not have to open it. In Cursor chat, type `/aik-<verb>` anywhere: the machine-wide command finds the workspace, says `Using workspace: ...` when it is not simply the folder you are in, and follows `.aik/skills/<verb>/SKILL.md` here, with this folder as the working directory. In a terminal, `aik <verb>` does the same.

The workspace is chosen in this order, stopping at the first step that gives exactly one:

1. **Named:** `--ws <name>` or `AIK_WORKSPACE=<name>` in a terminal; `@pebble`, `@pebble-aik` or `pebble:` first in a chat command. A name is the workspace's name, that name without suffix `-aik`, `-workspace`, `-kb`, or `-knowledge`, or its team, in any case. An unknown or ambiguous name is an error that lists the choices.
2. **Where you are:** the folder (or the file you have open) is inside a workspace.
3. **Under this folder:** exactly one workspace known to `aik list` is below it.
4. **Your default:** the one saved with `aik use <name>` for this folder or a folder above it.
5. **The only one** known on this machine.

If none of these gives one, Cursor shows a question card listing the workspaces (team, folder, engine version) and offers to remember the pick for the folder; a terminal asks, or, with no terminal, lists them with the exact `--ws` and `aik use` to type and exits with status 1. A workspace you have cloned is known to aik after `aik add <folder>`.

Remote and cloud agents do not receive machine-wide skills. There, an agent reads `AGENTS.md`, which lists each verb with its file under `.aik/skills/`, and follows that file with this workspace as the working directory. A teammate without aik installed can do the same.
