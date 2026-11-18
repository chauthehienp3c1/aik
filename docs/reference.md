# Reference

How the engine is put together. You do not need this to use it: the steps are in the [README](../README.md).

## How it fits together

```mermaid
flowchart LR
  subgraph IN[Inputs: adapters]
    R[Code repos]
    M[Markdown and PDF]
    T[Meeting transcripts]
    P[GitHub PRs]
    X[Confluence, OneDrive, Rally: export, then ingest]
  end
  subgraph WS[Workspace: one git repo per team]
    N[sources/normalized and manifest]
    K[kb pages and index]
    RL[roles reading paths]
  end
  subgraph OUT[Outputs: publishers]
    C[Confluence]
    D[Static site / GitHub Pages]
    MD[Markdown bundle]
  end
  IN -->|aik-ingest| N
  N -->|aik-onboard and aik-ask| K
  K --> RL
  K -->|aik-refresh| K
  K -->|publish: one-way copy| OUT
```

- **Inputs are independent.** Every source type has an adapter with the same contract: produce Markdown with metadata in `sources/normalized/` and record the source in `sources/manifest.yaml`.
- **Markdown and Mermaid in git are the single source of truth.** Publishers (Markdown bundle, static site, Confluence) make one-way copies; nothing published is read back. See [publishing.md](publishing.md). Published copies can carry an attribution stamp and an `aik-provenance.json` manifest (optionally signed with SSH: `aik sign`, `aik verify`). The page-verification skill `/aik-verify` is separate: it uses `aik run verify-packet` and `verify-stamp`, not `aik verify`.
- **Teams are isolated.** A skill reads and writes only inside the workspace it runs in. Raw exports stay out of git. Nothing flows from a workspace back into this repository.

## Choosing a workspace

A team has one workspace (a git repository; names like `<team>-aik` or `<team>-workspace` are common), and one machine can hold several. Every workspace verb (`aik status`, `aik ingest`, `aik lint`, ..., `aik run`, `aik doctor`, `aik upgrade`) and every `/aik-<verb>` skill picks the one to act on with the same rule, implemented once in `src/resolve.mjs`. It takes the first step that yields exactly one workspace:

| Step | Rule |
|---|---|
| 1. Named | `--ws <name>`, else the `AIK_WORKSPACE` environment variable; in chat `@pebble`, `@pebble-aik`, `pebble:` or `--ws pebble` as the **first word** of the command, and only as a bare name (letters, digits, `-`, `_`). A name matches the registered workspace name, that name with a known suffix (`-aik`, `-workspace`, `-kb`, `-knowledge`) stripped once, or the `team` value: the whole name, in any case. **There is no prefix matching** (`pebble` matches `pebble-aik`, `peb` matches nothing; the same name on two workspaces is ambiguous). The folder of a workspace also works. An unknown or ambiguous name is an error that lists the choices. |
| 2. Context | The current folder (in chat, a file you have open or mention) is inside a workspace, at any depth. |
| 3. Under the folder | Exactly one workspace recorded in `~/.aik/workspaces.json` is located below the current folder. |
| 4. Saved default | The default saved for this folder with `aik use`, or for the nearest folder above it. |
| 5. The only one | Exactly one workspace is recorded on this machine. |
| 6. Ask | A person at an interactive terminal is prompted (a number or a name, then whether to remember it for this folder). With no terminal, aik prints every workspace (team, folder, engine version), the exact `--ws <name>` and `aik use <name>` to use, and exits 1. An agent (`AIK_AGENT=1` or `CURSOR_AGENT`) never waits on that prompt: `aik <verb>` prints the same JSON as `aik resolve --json` on stdout and exits 3. A skill shows one question card with a "remember for this folder" choice, and on that choice runs `aik use`. |

In chat only the first word can name a workspace. Everything else is the request, untouched: a git address (`git@github.com:org/name.git`), a Cursor mention such as `@api-gateway/README.md` (a file or folder inside a workspace tells aik where you are, it is not a name; the mention of a workspace's own folder names it), and an opening word such as `Note:` (when `note` matches no workspace the command runs without a name).

Whenever the workspace was not simply the one the current folder is in, aik prints `Using workspace: <name> (<Team>)`: to standard error in the terminal, so piped output stays clean. A workspace folder that no longer exists is ignored by steps 3 to 5.

`--ws <name>` is aik's own flag: it is removed before the workspace's script runs, and everything else (arguments, standard input, the working directory, the exit status) passes through unchanged. After a bare `--` the words belong to the script, even `--ws`. A script's own `--workspace <dir>` is accepted when it names the workspace that was chosen, and refused otherwise.

| Command | What it does |
|---|---|
| `aik use <name> [--folder <dir>]` | Saves a default workspace for the folder (and everything below it) in `<aik home>/defaults.json`, next to `workspaces.json`: machine-local, mode 0600, never in a repository. |
| `aik use` | Shows the default that applies to the current folder, and the folder it was saved for. |
| `aik use --clear [--folder <dir>]` | Removes the default saved for exactly that folder; if the one that applies comes from an ancestor, says where to clear it. |
| `aik list` | Marks the workspace that is the default for the current folder. |
| `aik resolve [--ws <name>] [--from <file or folder>] [--verb <verb>] [--intent "<text>"] [--json]` | Read-only. Reports the workspace that would be used and how it was chosen. JSON includes `standards_dir` (engine professional-work folder). With `--intent`, prints mapped action, confidence and whether it is a write action. With `--verb` it also reports which skill file to follow (`.aik/skills/<verb>/SKILL.md`, or the pre-0.10.0 `.cursor/skills/aik-<verb>/SKILL.md` with an upgrade notice, or none). Exit status: 0 chosen (or intent-only), 3 a choice is needed (`candidates`), 4 the name is unknown or ambiguous, 5 no workspace is known, 1 error. The skills read the JSON. |

The three commands that need a person at a terminal (`aik review`, `aik findings decide`, `aik work approve`) are reached the same way and still refuse without one.

## Upgrade a workspace to a newer engine

The workspace records the engine version it came from (`engine_version` in `aik.config.yaml`) and carries a copy of the engine's skills, scripts and templates, so it works with nothing else installed. To take a new engine release:

```bash
aik update                            # move the installed engine, refresh the Cursor commands, and bring every workspace in `aik list` level
aik update --main                     # follow the source clone on main (commit-to-commit; install records channel in ~/.aik/update-state.json)
aik update --check                    # report only; --no-workspaces skips the workspace pass; --to vX.Y.Z pins release channel
aik upgrade ../my-team-aik --check  # ONE workspace: show what would change (exit 1 if anything would)
aik upgrade ../my-team-aik          # apply; the changes are left uncommitted, so review `git diff` and commit them when convenient
```

`aik update` prints one line per workspace (`upgraded from X to Y`, `already current`, or `skipped` with the reason), keeps going when one fails, and exits 1 if any workspace was not brought level. It never runs git in a workspace. It also installs the engine's own document libraries (the readers behind `aik ingest <item>...`) with `npm ci --omit=dev` when they are missing or the release changed them; that needs network access to the npm registry, and when it fails `aik update` says so and exits 1 after finishing the rest. To remove aik from the machine: `aik uninstall` ([install.md](install.md)); it keeps your workspaces. `aik upgrade <dir>` is the same step for one folder, for a workspace that is not recorded yet (a fresh clone: `aik add` it, then `aik update`).

**Release channel** (curl, `bin/install vX.Y.Z`, or `aik update --to vX.Y.Z`): the engine step tries a short HTTP download first (about 5s connect, 20s total, one attempt). If that fails it uses git and the latest release tag (or the tag you named). **Main channel** (`bash ~/aik/bin/install` with no tag, or `aik update --main`): fetches and ff-only pulls `${AIK_SRC_DIR:-$HOME/aik}` (or `AIK_ENGINE_SOURCE`), compares **commits**, and moves the engine to that HEAD even when `package.json` version matches an existing tag. Each run prints `Update channel: main|release (…)`.

Install and update record the channel, source path and engine commit in `~/.aik/update-state.json`. Older installs without a marker are detected: engine HEAD exactly on a release tag ⇒ release, otherwise main. Staged swap safety is unchanged: a new tree is installed beside the live engine and swapped only after `aik --version` succeeds. A dirty source clone skips `git pull`. When HTTP download has failed before, the state file skips the wait. Offline: see README / [install.md](install.md) (git archive).

If you manage an engine clone yourself instead of installing with `install.sh`: `git fetch --tags && git checkout vX.Y.Z` in it, then `bin/aik upgrade <workspace>` in each (`aik update` only manages the installed engine). The engine is whichever checkout contains the `aik` you run.

`upgrade` replaces **only engine-managed files** (listed in the workspace's `.aik/engine.lock.json`, and only under `AGENTS.md`, `WORKING-AGREEMENT.md`, `.aik/skills/`, `templates/`, `scripts/`, `.aik/adapters|publishers|schema|docs/`), runs any schema migration, and restamps the version. It never touches `kb/` (apart from the placeholder refresh below), `sources/`, `roles/`, `work/`, `findings/`, `ownership/`, `publish/` (a team's own site templates and Confluence record), `CHANGELOG.md`, workflows or the team's values in `aik.config.yaml`.

**Placeholder pages are refreshed too, but only when they are provably untouched.** A `kb/` page is replaced with the new template version only if the template ships a page at that path, the workspace page still says `status: placeholder`, and its text is byte-for-byte (line endings aside) a placeholder this engine or an earlier release shipped (init records the hashes in the lock; the engine also knows the v0.1.0 and v0.2.0 ones). Anything else is left alone, and `upgrade` says which pages it left. A page a team has written in is never replaced. If someone edited an engine-managed file by hand, the edit is saved under `.aik/backup/` before it is replaced. **An unedited `README.md` is refreshed the same way** (it must be exactly what an engine release wrote, or match an earlier release's template everywhere but its name, team, version and date); an edited one is the team's and is left alone. More in [docs/upgrading.md](docs/upgrading.md).

## Connect sources automatically (optional)

> Make this workspace repository private before fetching automatically: what is fetched becomes text in git.

Manual import is the default. Optionally aik fetches Confluence, OneDrive, GitHub pull requests, or a team skill for Rally and recorded meetings.

1. **Nothing switches on for you.** `aik init` asks; the default is no. To skip, press Enter or pass `--adapters manual`. `AIK_INSTALL_POLICY=never` removes the questions.
2. **Every connector is its own yes.** Aik shows what it is, then `[y/N]`. A yes adds `.cursor/mcp.json` (not committed). No "all".
3. **Look, or change your mind**

   ```bash
   aik adapters
   aik adapters remove confluence
   ```

4. **Add your team's own.** Put a skill in `adapters/<name>/` whose `SKILL.md` says `provides: docs.fetch` (never inside `.aik/`). Then run `aik adapters set confluence skill:<name>` and open a pull request: the choice is committed. To find skills sibling repos already ship: `aik adapters discover` or `aik init … --discover-repos`, then `aik adapters apply-discover` (see [adapters README](../engine/adapters/README.md)).
5. **Keep a choice to yourself.** Add `--personal`, or set `AIK_ADAPTER_CONFLUENCE`. It stays on your machine in `.aik/local.yaml`, which is git-ignored. Overriding a team-required adapter needs `--break-glass` (refused in CI).
6. **Protect the choice.** Put your team in `.github/CODEOWNERS` and turn on "Require review from Code Owners" for the default branch.

[What each provider must offer, the pinned connectors, the safety rules](engine/adapters/README.md)

## What is in this repository

```text
README.md  CHANGELOG.md  package.json   no dependencies; "type": "module"
install.sh                 the one-time installer (curl or from a clone); docs/install.md says what it does
bin/install              clone or update ~/aik, run install.sh from local files, then aik update (no curl)
bin/aik                  CLI: init | update | upgrade | doctor | list | add | use | resolve, plus workspace verbs (status, ingest, sync, stale, lint, index, coverage, banners, cite, findings, work, review, publish, explore, adapters, own, run)
src/                       the CLI's implementation (init, update, upgrade, running a workspace's scripts, choosing a workspace (resolve.mjs), the per-machine home, the global skills (globalskills.mjs), the global rule (globalrules.mjs), README refresh, managed-file mapping)
global/skills/aik/       the front-door and router skill (/aik), installed into ~/.cursor/skills by install.sh and `aik update`; not copied into workspaces
global/router.template.md  the one template the thirteen /aik-<verb> router skills are generated from (with each real skill's description), installed the same way
global/rules/              the always-applied professional-work rule, installed by src/globalrules.mjs into ~/.cursor/rules, and, when the tool's folder exists, ~/.claude/rules (Claude Code), a marked block in the Codex home's AGENTS.md (OpenAI Codex) and ~/.gemini/config/rules (Google Antigravity); not copied into workspaces
global/standards/professional-work/  the standard, the engineering-artifacts, code-review, design-and-build, knowledge-work and change-and-versioning playbooks (tool- and lifecycle-neutral: backlog tool, tracker and stage names are the team's own), the shared engineering checks and the sample document packs the rule points to; they stay in the engine
engine/                    copied into every workspace by init/upgrade
  AGENTS.md                always-on agent rules: trust order, grounding rules, page style
  WORKING-AGREEMENT.md     one page: stages, tiers, budgets, who decides what (role-neutral)
  skills/                  shipped into each workspace as .aik/skills/<verb>/: aik-onboard, aik-ask, aik-explore, aik-ingest, aik-refresh, aik-verify, aik-shape, aik-brief, aik-check, aik-reconcile, aik-own
  adapters/                one doc per input type (the scripts are in scripts/adapters/)
  publishers/              the publishers' contract and docs, the default Docusaurus site template (`docusaurus/default/`)
  templates/               page, flow, component, decision, and work/ (one per artifact kind)
  scripts/                 build-index, check-stale, lint-kb, lint-work, work, own, left-out, findings, scope-check, ingest, sync-sources, publish, explore, adapters, doctor, sync-status, cite, verify-packet, verify-stamp, review, adapters/, lib/
  schema/                  config, manifest, frontmatter, work, finding and ownership schemas, plus migrations/
workspace-template/        the empty skeleton `aik init` starts from
examples/demo-workspace/   a FICTIONAL project (Pebble Pizza) for demos and for testing the engine
examples/make-pebble-api.mjs  builds the fictional repo the demo refers to
test/                      node:test suites (`npm test` gate, `npm run test:full`; see testing.md)
docs/                      task guides (sources, refresh, publishing, status, workspace: shipped into every workspace) and how upgrade and the linter behave
```

The schemas live under `engine/schema/` (not at the repository top) because a workspace's scripts need them to run offline, so they are shipped into the workspace like everything else under `engine/`.

### The skills

Each skill is a set of instructions (`SKILL.md`, some with companion files). The text lives in the workspace at `.aik/skills/<verb>/`, pinned to the workspace's engine version, and is engine-managed. Cursor does not scan `.aik/`, so the commands it shows are the machine-wide routers (`~/.cursor/skills/aik-<verb>/SKILL.md`, one per verb, generated from `global/router.template.md`), which resolve the workspace and read that file. Two skills with the same folder name hide each other in Cursor's `/` list, which is why a workspace must not keep a nested `.cursor/skills/aik-<verb>/`. An agent without the routers (a cloud or remote agent, a teammate without aik) reads the verb's file through the table in the workspace's `AGENTS.md`.

**Everyday (seven words):** `/aik` routes plain chat to **add**, **learn**, **ask**, **prepare**, **check**, **handover**, **share** (`global/skills/aik/SKILL.md`). Each maps to a menu skill (`/aik-add`, `/aik-learn`, …). **Advanced names** below are the same jobs with older paths.

| Skill | Who | What it does |
|---|---|---|
| `/aik-add` | everyone | Everyday name for bringing material in; follows `.aik/skills/ingest/SKILL.md` after confirmation. |
| `/aik-onboard` | new member | Role intake, then a staged walk-through (map the sources, ten-minute orientation, depth for the role, the first task). Stops after each stage. Writes no page until a source is registered; cites every statement; runs `/aik-verify` before proposing anything. If the kb already has content it reads and updates it instead of starting over. |
| `/aik-ask` | everyone | Answers a question only from the sources, with citations (kb first, sources second), says so when the sources do not contain the answer and records the question, then writes what it learned back into `kb/`. The main entry point for current members. |
| `/aik-explore` | new member who does not know what to ask | Plays a curious newcomer in the person's role: proposes about ten questions drawn from this system (findings, missing pages, recent activity, the first task), answers them one at a time from the sources with citations, raises follow-ups and concerns (a concern is a labelled question, never a statement), writes what was learned back through the cited route, and ends with a short recap. Guided (stops after each question) or unattended (one short digest, nothing committed). Progress is per person and git-ignored. [Explore](explore.md). |
| `/aik-learn` | members catching up on the code | Builds cited per-service pages under `kb/system/`, main flow pages under `kb/flows/` (`templates/service-flow.md`), and a service map from registered clones; scripts extract Spring facts and edges, the agent writes prose only over that output. [Learn](learn.md). |
| `/aik-ingest` | everyone | Same job as `/aik-add` (legacy name). Registers sources through the right adapter, updates the manifest, spot-checks reliability. Several code repositories (paths or git URLs, pasted or after the command) go in one `aik ingest repo` call. |
| `/aik-publish` | maintainers, anyone sharing the knowledge base | Builds the Docusaurus website on the person's machine to look at (`aik publish site`), asks for a template the first time, relays the preview and the `npm run serve` command, can write a Markdown or Confluence copy, and **never deploys**: it tells the person to run `aik publish site --deploy` themselves. |
| `/aik-refresh` | maintainers | Uses `check-stale` to re-verify only affected pages (re-citing every statement), runs `/aik-verify`, updates `verified_at`, regenerates the index, adds a changelog entry, and prepares a branch for review. |
| `/aik-verify` | the other skills, and anyone | A separate agent, given only a page and the text it cites, judges each statement and diagram element supported / partly / not supported. Unsupported statements are removed or become questions; the pass is recorded on the page. For a slimmed artifact it also runs a **completeness check**: did dropping the rest of the original lose a rule? |
| `/aik-shape` | product, business, anyone who owns an artifact | **Slim mode:** turns a long, repetitive original into a one-screen artifact in which every line quotes the original, lists mechanically what was left out, and files a finding when the original contradicts the code. **Gate mode:** reviews a draft for clear scope before approval. |
| `/aik-brief` | whoever picks the work up | Generates the detail one role needs: what exists today (cited and linted) and clearly labelled proposals that never flow into `kb/`. |
| `/aik-check` | QA, reviewers | Compares a change with the story's criteria and the brief's scope: a cited verdict per criterion (or "no evidence"), files outside the brief, `kb/` pages the change touches. |
| `/aik-reconcile` | the team | Lists where documents, artifacts and code disagree as findings, puts each decision to a person, and updates only what a decision says is wrong. |
| `/aik-own` | whoever hands over an artifact, a document or a pull request | Accepts a path, a folder, a repo folder or a GitHub or document URL; asks two or three questions about the material (wrong options come from the material, every question has "Not sure"), compares the answers with quoted lines, and records an ownership note the owner signs at a terminal. Answers, never scores; never blocks. `/aik-own review <target>` shows a note and suggests follow-up questions, and writes nothing. [Ownership notes](lifecycle.md#ownership-notes-the-owner-can-explain-what-they-hand-over). |

### The scripts

`aik <verb>` runs the matching script of the workspace it acts on ([how it is chosen](#choosing-a-workspace); its own pinned copy, never the installed engine's), from any folder: arguments, standard input and exit status pass through unchanged, and the scripts that need a person at a terminal still check for one. `node scripts/<script>.mjs` does the same without the `aik` command. The verb is the script's name except `sync` (`sync-sources`), `stale` (`check-stale`), `lint` (`lint-kb`), `search` (`search`) and `banners` (`sync-status`); `aik run <script>` reaches the rest (including `build-index` for kb-only regeneration).

| Script | What it does |
|---|---|
| `scripts/status.mjs` | `aik status`: counts sources, pages, out-of-date pages and open findings from the files, and prints the one next thing to do (a terminal command, or the `/aik-...` to type in Cursor chat). Read-only; no model. |
| `scripts/index.mjs` | `aik index`: regenerates `kb/index.md` and maintains `.aik/index.db` (FTS). `--check` for CI (kb only); `--full` / `--status` for the search index. |
| `scripts/build-index.mjs` | Library and `aik run build-index`: regenerates `kb/index.md` only (skills may call it after edits without rebuilding FTS). |
| `scripts/check-stale.mjs` | Reports pages out of date relative to their sources (see "Refresh" below). |
| `scripts/lint-kb.mjs` | Checks that every statement has a citation that resolves (file, lines, quote word for word, commit), that diagrams are backed, plus frontmatter, evidence rules, links, Mermaid structure, secrets, index freshness. [What it does and does not check](docs/lint-kb.md). |
| `scripts/sync-status.mjs` | Writes the review-status banner under each page title (second-agent check, human review) from the page's records. |
| `scripts/cite.mjs` | Prints the exact lines, quote, PR or timestamp to cite, so a citation is never written from memory. |
| `scripts/verify-packet.mjs`, `verify-stamp.mjs` | Build what the second agent is given; record its pass only if its report covers every item and all are supported. |
| `scripts/review.mjs` | A teammate records, at an interactive terminal, that they reviewed a page. |
| `scripts/ingest.mjs` | Runs an adapter and registers the source. `repo <repo> [<repo> ...]` ingests several code repositories at once (each a clone path or a git URL; ids from the repository names; a URL is cloned under `<aik home>/repos/<workspace>/<id>`); writes `sources/inventory/<id>.json` ([reference-inventory.md](reference-inventory.md)); `folder` ingests a whole folder of mixed exports; `locate` records where a clone is. |
| `scripts/sync-sources.mjs` | Brings each source up to date where it can, then prints the freshness report. Repo refresh re-ingests and rebuilds `sources/inventory/<id>.json`. [Refresh](refresh.md). |
| `scripts/coverage.mjs` | `aik coverage`: how much of each normalized doc and each repo inventory appears in `kb/` and `roles/` citations (`--json`, `--min <pct>`). |
| `scripts/onboard.mjs` | `status` (where the person stopped in `/aik-onboard`, what is next, and what the progress claims that is no longer true), `mark intake\|stage\|chunk\|finish\|site\|pace\|coverage\|verify`, `reset [--stage N]`. Progress may also store coverage snapshots (`mark coverage baseline\|latest --file`) and second-agent verify outcome (`mark verify done` or `skipped --reason`) at Finish. The per-person file `.aik/onboard/progress.json` holds dates, step numbers and kb page paths, never an answer; the roles and first task are read from the explore record. Writing takes the workspace write lock. |
| `scripts/explore.mjs` | `status`, `candidates` (what questions can be drawn from: pages still placeholders, open findings, recent commits and pull requests, each with the line to cite), and the progress file `.aik/explore/` that `/aik-explore` keeps (role, agenda, covered / unanswered / skipped; limits on agenda size and digest length; refuses a question that names a finding, page or commit that does not exist). [Explore](explore.md). |
| `scripts/learn.mjs` | `scope [repo ...]`, `facts <repo>`, `edges [repo ...]`, `check <kb/page.md>` — Spring profile static facts and integration edges for `/aik-learn`; run `check` on service, flow, and map pages; exit `2` when `check` finds diagram, sample, or table problems. [Learn](learn.md). |
| `scripts/adapters.mjs` | `aik adapters`: which provider brings each source type in (manual unless someone chose otherwise), who chose it (default, team or personal) and what is wrong with it; `set` and `remove` edit only the `adapters:` block (or, with `--personal`, `.aik/local.yaml`), and a built-in connector is set up only after a yes to that one connector. [Contract, pinned connectors, safety](../engine/adapters/README.md). |
| `scripts/publish.mjs` | One-way copies of the pages: Markdown bundle, Docusaurus site (built locally, `--deploy` to GitHub Pages after a typed confirmation), Confluence. Refuses unless `lint-kb` is clean. [Publishing](publishing.md); the template contract is `.aik/publishers/docusaurus.md`. |
| `scripts/lint-work.mjs` | Checks work artifacts and findings: sections, size, parents, citations of slim artifacts, criteria and evidence, approvals and checks that went out of date. `lint-kb` runs it too. [What it does and does not check](docs/lifecycle.md). |
| `scripts/work.mjs` | `new` scaffolds an artifact (validated id and kind), `list`, and `approve`, which records an owner's approval and only runs at a terminal. |
| `scripts/own.mjs` | `aik own`: `due` (what is waiting for you), `resolve` (a path, folder, repo folder or URL to targets on this machine; no network), `place` (where notes for another repo's files go; asked once per repo, remembered in `.aik/local.yaml`), `record` (validate and write a note; derives each outcome; refuses a quote that is not word for word in the material), `sign` (the owner, at a terminal only), `show [--paste]`, `list`, `index [--check]` (generates `ownership/index.md`). [Ownership notes](lifecycle.md#ownership-notes-the-owner-can-explain-what-they-hand-over). |
| `scripts/left-out.mjs` | Lists, mechanically, every block of an original that a slim artifact does not cite, sorted by whether it looks like a rule, limit or number. |
| `scripts/findings.mjs` | `new` raises a mismatch with both sides cited; `decide` records a person's decision and only runs at a terminal; regenerates `findings/index.md` and `kb/doc-vs-code.md`. |
| `scripts/scope-check.mjs` | Compares the files a change touched (read-only `gh pr view`, or `git diff --name-only`) with a brief's declared paths and the `kb/` pages that rest on them. |
| `scripts/doctor.mjs` | Checks a workspace: config valid, engine files present and matching the pin, manifest valid, `.gitignore` keeps exports out, tools available. |

### The adapters (inputs)

| Adapter | Status | Implemented as | Relies on |
|---|---|---|---|
| repo (clone path or git URL; several at once) | implemented | script | `git` |
| markdown | implemented | script | nothing |
| pdf | implemented | script | `pdftotext` (poppler); text layer only, no OCR |
| transcript (`.vtt`/`.txt`) | implemented | script | nothing |
| github-pr | implemented | script | `gh`, logged in |
| confluence, onedrive, rally | **not implemented** | a doc stating so, with the interim route (export to `sources/exports/`, then ingest the export; [sources.md](sources.md)) | - |

A team can choose a provider that fetches a type's content into `sources/exports/` for it (a skill of its own, an MCP server or a program; `aik adapters`). That is optional, off by default, and never changes what the adapters above do with the file. Zoom and Rally have no built-in connector.

`ingest.mjs folder` picks the adapter by file type and says, per file, what it could not read or tell. Prior normalized text is kept under `sources/history/`; `aik ingest url` is behind `ingest.fetch_urls` (default false).

### Repo structural inventory and KB coverage (unreleased engine)

When the workspace engine ships `aik coverage`, each code source has `sources/inventory/<id>.json` (schema `aik-inventory-1`) produced by `aik ingest repo` / `aik sync`. `aik coverage [--json] [--min <pct>]` measures how much of ingested document lines and repo inventory items are cited in `kb/` and `roles/`. `/aik-onboard` records coverage baselines in `.aik/onboard/progress.json`, reports deltas at stage ends, and treats coverage thresholds as a Finish gate. Workspaces on an older engine without the command are told to run `aik update` — agents do not invent percentages. Contract detail: `docs/reference-inventory.md` (shipped with the inventory release).

### Refresh and versioning

Each page's frontmatter records what it was checked against (`verified_at: { date, commit }` and `sources[].paths`). `check-stale` uses it: for a repo source, a page is stale when files under its `paths` changed between its commit and the repo's HEAD; for other sources, when the source's recorded `modified` date is after the page's `verified_at.date`; pages not re-verified for `refresh.max_age_days` are listed as aging. `node scripts/sync-sources.mjs` first brings the sources up to date and prints this report; `/aik-refresh` re-verifies the pages it lists, and only those, and the change goes through a pull request ([refresh.md](refresh.md)). The workspace `CHANGELOG.md` is "what changed since I last looked".

**What CI can honestly check.** The weekly GitHub workflow runs `check-stale` where the team's code repos are not checked out. It can report documents that changed after pages were verified, pages whose repo commit differs from the manifest's (as *possibly* stale, not confirmed), unknown sources and aging pages. It cannot see new commits in a code repo until someone runs `sync-sources` on a machine with a clone. A quiet report is not proof nothing changed.

## Standards the agent carries

`engine/AGENTS.md` is always on in a workspace. In short: **trust order** (code and config, then git history and PRs, tickets, meeting transcripts, human-written docs, AI-generated or undated docs last), **authority by question** (users and data for what the problem is, the approved artifact for what was intended, the code for what exists today; a difference between them is a **finding** that a person decides, never a quiet choice of side), **grounding** (a page holds only what a registered source states, each statement with a citation; no sources, no pages; the agent's own inferences are questions, not statements; chat answers say so when the sources do not answer; the agent never marks a page human-reviewed), **evidence labels** (Verified: every statement rests on code or history; Documented only) derived from the citations, **gaps go on the open-questions list** with a suggested person to ask rather than being guessed, and a **page style** built for readers (one-line summary; **skim** pages ~five minutes with one diagram; **depth** pages with `layer: depth` and no reading-time cap, several diagrams allowed with ≤12 nodes each; evidence at the bottom; no secrets or personal data).

## Security notes

Subprocesses always get argument arrays (never a shell string). `install.sh` validates its version, repository and paths before use, uses no sudo, edits no shell startup file, refuses to overwrite an `aik` command, engine folder or Cursor skill that is not its own, and runs git without credentials (a logged-in `gh` is used only if that fails, for a private fork). Workspace names, source ids, repo names, URLs and dates are validated before use; `init`, `upgrade` and the adapters write only through a path-containment check that also refuses symlink escapes; `upgrade` refuses lock entries outside the engine-managed area. Credentials in remote URLs are stripped before anything is recorded; no tokens are read, logged or committed (`gh` keeps its own). The workspace template's `.gitignore` keeps `sources/exports/` and `.aik/local.yaml` out of git, and `lint-kb` flags common token shapes. `publish.mjs` refuses to run unless `lint-kb` is clean (secrets check included) and scans what it is about to send again; it writes only into a folder inside the workspace that is not part of the workspace's own content (and only reuses one it made), escapes everything it writes into HTML, drops raw HTML, comments and unsafe links from pages, treats site templates as data (placeholders only; no scripts or SVG copied), builds the site and stops (no push, no Pages switch), and for Confluence reads the token from the environment only, never writes or prints it, and updates only pages it created. `ingest.mjs folder` refuses a file that looks like it holds a credential. `sync-sources` fast-forwards clean registered clones by default (`--no-pull` records only). None of this makes it safe to put secrets in the knowledge base.

## Development

```bash
npm test            # release gate (critical tests, ≤180s wall); see testing.md
npm run test:full   # gate plus slow / e2e tests
npm run demo:check  # fails if examples/demo-workspace has drifted from the engine
npm run demo:sync   # refresh the demo's engine files after changing the engine
```

Releases are git tags `vX.Y.Z` matching `package.json` after **`npm test`** (the gate) passes; see [CHANGELOG.md](CHANGELOG.md) and [testing.md](testing.md). A change to a file format bumps `engine/schema/version.json` and ships a migration (see [engine/schema/README.md](engine/schema/README.md)).
