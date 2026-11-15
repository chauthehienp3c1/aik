# team-atlas

**The engine for team knowledge bases.** When someone joins an engineering team they meet a mountain of documentation (much of it AI-generated: fluent, but of unknown accuracy), code, pull requests, tickets and meeting transcripts.
team-atlas gives each team a **workspace**, a git repository holding a knowledge base that is tailored by role, labelled with how sure each statement is, kept fresh by a refresh mechanism, and maintained by the same people who use it.

This repository is **only the engine**: Cursor agent skills, agent rules, page templates, scripts, schemas and a small CLI. It contains **no company content**. A team's knowledge lives in the team's own workspace repository, created from this engine.

> **Status: first working draft (v0.1.0).** What exists and what does not is stated plainly in [What is and is not built](#what-is-and-is-not-built).

## How it fits together

```mermaid
flowchart LR
  subgraph IN[Inputs: adapters]
    R[Code repos]
    M[Markdown and PDF]
    T[Meeting transcripts]
    P[GitHub PRs]
    X[Confluence, OneDrive, Rally: planned]
  end
  subgraph WS[Workspace: one git repo per team]
    N[sources/normalized and manifest]
    K[kb pages and index]
    RL[roles reading paths]
  end
  subgraph OUT[Outputs: publishers, planned]
    C[Confluence]
    D[Docs site]
  end
  IN -->|atlas-ingest| N
  N -->|atlas-onboard and atlas-ask| K
  K --> RL
  K -->|atlas-refresh| K
  K -.->|one-way copy, not built yet| OUT
```

- **Inputs are independent.** Every source type has an adapter with the same contract: produce Markdown with metadata in `sources/normalized/` and record the source in `sources/manifest.yaml`.
- **Markdown and Mermaid in git are the single source of truth.** Publishers (Confluence, a docs site) will push one-way copies; none are built yet.
- **Teams are isolated.** A skill reads and writes only inside the workspace it runs in. Raw exports stay out of git. Nothing flows from a workspace back into this repository.

## Start a workspace for your team

You need Node 18+ and git. There is nothing to `npm install`: the scripts use only Node's standard library.

```bash
git clone https://github.com/chauthehienp3c1/team-atlas.git
cd team-atlas
git checkout v0.1.0                       # pin the release you want
bin/atlas init payments-atlas ../payments-atlas --team "Payments"
cd ../payments-atlas
git add -A && git commit -m "Initialise workspace with team-atlas 0.1.0"
# create a repository for it (private by default is wise: it will hold company knowledge) and push
```

`atlas init <name> [path]` creates the workspace from `workspace-template/` plus the engine files, stamps the engine version in `atlas.config.yaml`, generates the index, and runs `atlas doctor`. The result is an **empty but usable** workspace: structure, placeholder pages that say plainly they are not filled in yet and which skill fills them, an empty source manifest, and no sources registered.

Then a new member opens the workspace in Cursor and runs `/atlas-onboard`. The workspace's own README explains how members start, ask, ingest and refresh.

## Upgrade a workspace to a newer engine

The workspace records the engine version it came from (`engine_version` in `atlas.config.yaml`) and carries a copy of the engine's skills, scripts and templates, so it works with nothing else installed. To take a new engine release:

```bash
cd team-atlas && git fetch --tags && git checkout v0.2.0     # the engine "checkout" you run IS the engine version
bin/atlas upgrade ../payments-atlas --check                  # show what would change (exit 1 if anything would)
bin/atlas upgrade ../payments-atlas                          # apply, then review `git diff` and open a pull request
```

`upgrade` replaces **only engine-managed files** (listed in the workspace's `.atlas/engine.lock.json`, and only under `AGENTS.md`, `.cursor/skills/atlas-*`, `templates/`, `scripts/`, `.atlas/adapters|publishers|schema/`), runs any schema migration, and restamps the version. It never touches `kb/`, `sources/`, `roles/`, `CHANGELOG.md`, workflows or the team's values in `atlas.config.yaml`. If someone edited an engine-managed file by hand, the edit is saved under `.atlas/backup/` before it is replaced. More in [docs/upgrading.md](docs/upgrading.md).

## What is in this repository

```text
README.md  CHANGELOG.md  package.json   no dependencies; "type": "module"
bin/atlas                  CLI: init | upgrade | doctor
src/                       the CLI's implementation (init, upgrade, managed-file mapping)
engine/                    copied into every workspace by init/upgrade
  AGENTS.md                always-on agent rules: trust order, evidence labels, page style
  skills/                  atlas-onboard, atlas-ask, atlas-ingest, atlas-refresh
  adapters/                one doc per input type (the scripts are in scripts/adapters/)
  publishers/              one doc per output target (contract; none implemented)
  templates/               page, flow, component, decision
  scripts/                 build-index, check-stale, lint-kb, ingest, doctor, adapters/, lib/
  schema/                  config, manifest and frontmatter schemas, plus migrations/
workspace-template/        the empty skeleton `atlas init` starts from
examples/demo-workspace/   a FICTIONAL project (Pebble Pizza) for demos and for testing the engine
examples/make-pebble-api.mjs  builds the fictional repo the demo refers to
test/                      node:test suites (npm test)
docs/                      how upgrade and the linter behave, and why
```

The schemas live under `engine/schema/` (not at the repository top) because a workspace's scripts need them to run offline, so they are shipped into the workspace like everything else under `engine/`.

### The skills

| Skill | Who | What it does |
|---|---|---|
| `/atlas-onboard` | new member | Role intake, then a staged walk-through (map the sources, ten-minute orientation, depth for the role, the first task). Stops after each stage. If the kb already has content it reads and updates it instead of starting over. |
| `/atlas-ask` | everyone | Answers a question with evidence and labels (kb first, sources second), then writes what it learned back into `kb/`. The main entry point for current members. |
| `/atlas-ingest` | everyone | Registers a source through the right adapter, updates the manifest, spot-checks reliability. |
| `/atlas-refresh` | maintainers | Uses `check-stale` to re-verify only affected pages, updates `verified_at`, regenerates the index, adds a changelog entry, and prepares a branch for review. |

### The scripts

| Script | What it does |
|---|---|
| `scripts/build-index.mjs` | Regenerates `kb/index.md` from page frontmatter, by topic and by role. `--check` for CI. |
| `scripts/check-stale.mjs` | Reports pages out of date relative to their sources (see "Refresh" below). |
| `scripts/lint-kb.mjs` | Checks frontmatter against the schema, evidence rules, links, Mermaid structure, secrets, index freshness. [What it does and does not check](docs/lint-kb.md). |
| `scripts/ingest.mjs` | Runs an adapter and registers the source. |
| `scripts/doctor.mjs` | Checks a workspace: config valid, engine files present and matching the pin, manifest valid, `.gitignore` keeps exports out, tools available. |

### The adapters (inputs)

| Adapter | Status | Implemented as | Relies on |
|---|---|---|---|
| repo | implemented | script | `git` |
| markdown | implemented | script | nothing |
| pdf | implemented | script | `pdftotext` (poppler); text layer only, no OCR |
| transcript (`.vtt`/`.txt`) | implemented | script | nothing |
| github-pr | implemented | script | `gh`, logged in |
| confluence, onedrive, rally | **not implemented** | a doc stating so, with the interim route (export to `sources/exports/`, ingest as Markdown/PDF/CSV) | - |

### Refresh and versioning

Each page's frontmatter records what it was checked against (`verified_at: { date, commit }` and `sources[].paths`). `check-stale` uses it: for a repo source, a page is stale when files under its `paths` changed between its commit and the repo's HEAD; for other sources, when the source's recorded `modified` date is after the page's `verified_at.date`; pages not re-verified for `refresh.max_age_days` are listed as aging. `/atlas-refresh` re-verifies those pages only, and the change goes through a pull request. The workspace `CHANGELOG.md` is "what changed since I last looked".

**What CI can honestly check.** The weekly GitHub workflow runs `check-stale` where the team's code repos are not checked out. It can report documents that changed after pages were verified, pages whose repo commit differs from the manifest's (as *possibly* stale, not confirmed), unknown sources and aging pages. It cannot see new commits in a code repo until someone re-ingests it. A quiet report is not proof nothing changed; the workspace README says so.

## Standards the agent carries

`engine/AGENTS.md` is always on in a workspace. In short: **trust order** (code and config, then git history and PRs, tickets, meeting transcripts, human-written docs, AI-generated or undated docs last), **code wins** when it disagrees with a doc and the disagreement is recorded in `kb/doc-vs-code.md`, **evidence labels** (Verified / Documented only / Inferred) on every finding, **gaps go on the open-questions list** with a suggested person to ask rather than being guessed, and a **page style** built for readers (one-line summary, five-minute read, evidence at the bottom, one Mermaid diagram of a fixed type per page kind, about a dozen nodes at most, no secrets or personal data).

## What is and is not built

Built and exercised by `npm test` (45 tests) and by hand: `atlas init|upgrade|doctor`, `build-index`, `check-stale`, `lint-kb`, `ingest` with the repo, markdown, transcript and pdf adapters (the pdf adapter is tested with a stub `pdftotext`; see below), the templates, the demo workspace and the three GitHub workflows.

Written but **not exercised end to end**: the four skills (they are instructions for an agent; nothing here runs them), the real `pdftotext` path, `lint-kb --mermaid-cli` (needs the Mermaid CLI; only its absence is tested), and the `github-pr` adapter beyond input validation unless you have `gh` access to a repository.

**Planned, not built:** the Confluence, OneDrive/SharePoint and Rally adapters; all publishers (Confluence, docs site).

**Limits to know about:** the linter checks Mermaid *structure* only, so a passing lint does not mean a diagram renders. Frontmatter and config use a small YAML subset (see [engine/schema/README.md](engine/schema/README.md); anything outside it is rejected with a line number, never misread). Trust tiers and evidence labels are only as good as the review that follows: nothing here can verify that a claim is true.

## Security notes

Subprocesses always get argument arrays (never a shell string). Workspace names, source ids, repo names, URLs and dates are validated before use; `init`, `upgrade` and the adapters write only through a path-containment check that also refuses symlink escapes; `upgrade` refuses lock entries outside the engine-managed area. Credentials in remote URLs are stripped before anything is recorded; no tokens are read, logged or committed (`gh` keeps its own). The workspace template's `.gitignore` keeps `sources/exports/` and `.atlas/local.yaml` out of git, and `lint-kb` flags common token shapes. None of this makes it safe to put secrets in the knowledge base.

## Development

```bash
npm test            # node:test, no dependencies
npm run demo:check  # fails if examples/demo-workspace has drifted from the engine
npm run demo:sync   # refresh the demo's engine files after changing the engine
```

Releases are git tags `vX.Y.Z` matching `package.json`; see [CHANGELOG.md](CHANGELOG.md). A change to a file format bumps `engine/schema/version.json` and ships a migration (see [engine/schema/README.md](engine/schema/README.md)).
