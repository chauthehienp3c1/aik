# team-atlas

**A shared, checked knowledge base for a team, built with Cursor.** A new member of a team meets a mountain of code, pull requests, tickets, meeting recordings and documents (much of it AI-generated: fluent, but of unknown accuracy). team-atlas gives the team one git repository, a **workspace**, in which agents write short pages about how the system works, **every statement cites a source that a script can check**, and anything nobody could find out is listed as a question instead of being guessed.
It also carries a lean way of working (short artifacts a person owns, detail generated when someone picks the work up, a register of where documents and code disagree): [docs/lifecycle.md](docs/lifecycle.md).

This repository is **only the engine** (Cursor skills, rules, templates, scripts and a small `atlas` command). It holds no company content: each team's knowledge lives in the team's own workspace repository. Status: working draft (v0.4.0); [what is and is not built](#what-is-and-is-not-built). Nobody can promise a language model never invents anything; what is and is not checked is in [docs/grounding.md](docs/grounding.md).

## Onboard to a new team

You need a Mac, Linux or Windows with WSL (native Windows is not covered), [Node.js](https://nodejs.org) 18.17 or newer, git and [Cursor](https://cursor.com). Nothing else.

> **Sensitive data.** Everything you ingest is committed to the team's workspace repository. If your team handles health, finance or HR data, check your company's policy before step 4, and keep the workspace on your company's own git host, not a public one.

### 1. Install atlas, once per machine

```bash
curl -fsSL https://raw.githubusercontent.com/chauthehienp3c1/team-atlas/v0.4.0/install.sh | bash
```

You should see `Installed atlas 0.4.0`. If it then asks you to add one line to your shell startup file, do that and open a new terminal. Check with `atlas --version`.
It puts the engine in `~/.atlas`, the `atlas` command in `~/.local/bin` and one small `/atlas` skill in `~/.cursor/skills`; no sudo, and it edits none of your files. [What exactly it does, and how to remove it](docs/install.md).

### 2. Get your team's workspace (one per team)

**If your team already has one**, clone it: `git clone <the team's workspace URL>`, then `atlas add <that folder>`.

**Only if it does not**, create it:

```bash
atlas init pebble-atlas --team "Pebble Pizza"
```

You should see `Created workspace pebble-atlas`, a health check ending `0 failure(s)` (warnings about optional tools such as `pdftotext` or `gh` are fine; they matter only if you ingest PDFs or pull requests), and a `Next:` list. Use your team's name. A second team gets a second workspace made the same way; you never copy the engine or another team's workspace. `atlas list` shows the workspaces on this machine.

### 3. Open that folder in Cursor

File > Open Folder, choose the workspace folder (not its parent). In the agent chat type `/atlas-` and you should see `/atlas-ingest`, `/atlas-onboard`, `/atlas-ask` and more. They exist only in this folder; anywhere else, `/atlas` finds the right folder for you.

### 4. Add the team's material

Have a local clone of the team's **code** repository (any folder; `git clone <url>` if you do not have one yet). In the chat, type `/atlas-ingest` and say what you have, for example "the code is at `~/code/pebble-api`" (it records the repository's remote URL so teammates can find it). Do the **code first**: everything else is checked against it. Then, one at a time: exported documents, meeting transcripts (a `.vtt` file is best), and GitHub pull requests.

- Tell it the meeting date of each transcript and, where you know it, when a document was written: that is what later tells the team a page has gone stale.
- Put raw files in `sources/exports/` first. That folder is never committed; only a cleaned-up copy under `sources/normalized/` is.
- Confluence, OneDrive/SharePoint and Rally have no adapter yet: export from them (Markdown, PDF or CSV), then ingest the export.

You should see each source added to `sources/manifest.yaml`, a copy in `sources/normalized/`, and the agent saying how far to trust it. No page is written from a source that was not ingested.

### 5. Run the onboarding

Type `/atlas-onboard`. Answer its questions in one message: your role, what you already know, your first task, how much time you have. It then works in stages and **stops after each one**: (1) which sources to trust, (2) a one-page orientation you can read in ten minutes, (3) depth for your role, (4) your first task. Say "continue", or tell it where to go deeper. Where Cursor can start a second agent, it checks every page before offering it to you; where it cannot, the page's banner says "Second-agent check: not done" and you should treat the page as unchecked.

You should end stage 2 with `kb/orientation.md`: a short page in which each statement has a footnote pointing at code, a document or a transcript.

### 6. Keep going

Ask questions with `/atlas-ask`; it answers only from the sources, cites them, and says so when they do not contain the answer. Say "test me" during onboarding and it asks five questions about what you should know by now.

### 7. Share it

Put the new pages on a branch and open a pull request for a teammate to review (ask the agent to prepare the branch, or `git switch -c onboarding`, `git add -A`, `git commit`). A workspace created in step 2 first needs a repository on your team's git host: create an empty private one, then `git remote add origin <url>` and `git push -u origin main`. The reviewer reads a few citations, looks at each page's banner, and records their review with `node scripts/review.mjs kb/<page>.md`. A page shows exactly how far it has been checked: by a script, by a second agent, by a person.

### Later

- **A new release of atlas:** `atlas self-update`, then `atlas upgrade <workspace folder>` for each workspace, review the diff and open a pull request. `atlas list` shows which workspaces are behind.
- **The workspace's own README** (`README.md` in the workspace) has the same steps for new members of a team that already has one, and what current members do day to day.

---

# Reference

Everything below is reference. You do not need it to get started.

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

## Upgrade a workspace to a newer engine

The workspace records the engine version it came from (`engine_version` in `atlas.config.yaml`) and carries a copy of the engine's skills, scripts and templates, so it works with nothing else installed. To take a new engine release:

```bash
atlas self-update                       # move the installed engine (~/.atlas/engine) to the latest release
atlas upgrade ../my-team-atlas --check  # show what would change (exit 1 if anything would)
atlas upgrade ../my-team-atlas          # apply, then review `git diff` and open a pull request
```

If you manage an engine clone yourself instead of installing with `install.sh`: `git fetch --tags && git checkout vX.Y.Z` in it, then `bin/atlas upgrade <workspace>`. The engine is whichever checkout contains the `atlas` you run.

`upgrade` replaces **only engine-managed files** (listed in the workspace's `.atlas/engine.lock.json`, and only under `AGENTS.md`, `WORKING-AGREEMENT.md`, `.cursor/skills/atlas-*`, `templates/`, `scripts/`, `.atlas/adapters|publishers|schema/`), runs any schema migration, and restamps the version. It never touches `kb/` (apart from the placeholder refresh below), `sources/`, `roles/`, `work/`, `findings/`, `CHANGELOG.md`, workflows or the team's values in `atlas.config.yaml`.

**Placeholder pages are refreshed too, but only when they are provably untouched.** A `kb/` page is replaced with the new template version only if the template ships a page at that path, the workspace page still says `status: placeholder`, and its text is byte-for-byte (line endings aside) a placeholder this engine or an earlier release shipped (init records the hashes in the lock; the engine also knows the v0.1.0 and v0.2.0 ones). Anything else is left alone, and `upgrade` says which pages it left. A page a team has written in is never replaced. If someone edited an engine-managed file by hand, the edit is saved under `.atlas/backup/` before it is replaced. **An unedited `README.md` is refreshed the same way** (it must be exactly what an engine release wrote, or match an earlier release's template everywhere but its name, team, version and date); an edited one is the team's and is left alone. More in [docs/upgrading.md](docs/upgrading.md).

## What is in this repository

```text
README.md  CHANGELOG.md  package.json   no dependencies; "type": "module"
install.sh                 the one-time installer (fetched at a release tag and piped to bash); docs/install.md says what it does
bin/atlas                  CLI: init | upgrade | doctor | list | add | self-update
src/                       the CLI's implementation (init, upgrade, self-update, the per-machine home, README refresh, managed-file mapping)
global/skills/atlas/       the one global Cursor skill (/atlas), installed into ~/.cursor/skills by install.sh; not copied into workspaces
engine/                    copied into every workspace by init/upgrade
  AGENTS.md                always-on agent rules: trust order, grounding rules, page style
  WORKING-AGREEMENT.md     one page: stages, tiers, budgets, who decides what (role-neutral)
  skills/                  atlas-onboard, atlas-ask, atlas-ingest, atlas-refresh, atlas-verify, atlas-shape, atlas-brief, atlas-check, atlas-reconcile
  adapters/                one doc per input type (the scripts are in scripts/adapters/)
  publishers/              one doc per output target (contract; none implemented)
  templates/               page, flow, component, decision, and work/ (one per artifact kind)
  scripts/                 build-index, check-stale, lint-kb, lint-work, work, left-out, findings, scope-check, ingest, doctor, sync-status, cite, verify-packet, verify-stamp, review, adapters/, lib/
  schema/                  config, manifest, frontmatter, work and finding schemas, plus migrations/
workspace-template/        the empty skeleton `atlas init` starts from
examples/demo-workspace/   a FICTIONAL project (Pebble Pizza) for demos and for testing the engine
examples/make-pebble-api.mjs  builds the fictional repo the demo refers to
test/                      node:test suites (npm test)
docs/                      how upgrade and the linter behave, and what each layer of checking does (grounding.md)
```

The schemas live under `engine/schema/` (not at the repository top) because a workspace's scripts need them to run offline, so they are shipped into the workspace like everything else under `engine/`.

### The skills

| Skill | Who | What it does |
|---|---|---|
| `/atlas-onboard` | new member | Role intake, then a staged walk-through (map the sources, ten-minute orientation, depth for the role, the first task). Stops after each stage. Writes no page until a source is registered; cites every statement; runs `/atlas-verify` before proposing anything. If the kb already has content it reads and updates it instead of starting over. |
| `/atlas-ask` | everyone | Answers a question only from the sources, with citations (kb first, sources second), says so when the sources do not contain the answer and records the question, then writes what it learned back into `kb/`. The main entry point for current members. |
| `/atlas-ingest` | everyone | Registers a source through the right adapter, updates the manifest, spot-checks reliability. |
| `/atlas-refresh` | maintainers | Uses `check-stale` to re-verify only affected pages (re-citing every statement), runs `/atlas-verify`, updates `verified_at`, regenerates the index, adds a changelog entry, and prepares a branch for review. |
| `/atlas-verify` | the other skills, and anyone | A separate agent, given only a page and the text it cites, judges each statement and diagram element supported / partly / not supported. Unsupported statements are removed or become questions; the pass is recorded on the page. For a slimmed artifact it also runs a **completeness check**: did dropping the rest of the original lose a rule? |
| `/atlas-shape` | product, business, anyone who owns an artifact | **Slim mode:** turns a long, repetitive original into a one-screen artifact in which every line quotes the original, lists mechanically what was left out, and files a finding when the original contradicts the code. **Gate mode:** reviews a draft for clear scope before approval. |
| `/atlas-brief` | whoever picks the work up | Generates the detail one role needs: what exists today (cited and linted) and clearly labelled proposals that never flow into `kb/`. |
| `/atlas-check` | QA, reviewers | Compares a change with the story's criteria and the brief's scope: a cited verdict per criterion (or "no evidence"), files outside the brief, `kb/` pages the change touches. |
| `/atlas-reconcile` | the team | Lists where documents, artifacts and code disagree as findings, puts each decision to a person, and updates only what a decision says is wrong. |

### The scripts

| Script | What it does |
|---|---|
| `scripts/build-index.mjs` | Regenerates `kb/index.md` from page frontmatter, by topic and by role. `--check` for CI. |
| `scripts/check-stale.mjs` | Reports pages out of date relative to their sources (see "Refresh" below). |
| `scripts/lint-kb.mjs` | Checks that every statement has a citation that resolves (file, lines, quote word for word, commit), that diagrams are backed, plus frontmatter, evidence rules, links, Mermaid structure, secrets, index freshness. [What it does and does not check](docs/lint-kb.md). |
| `scripts/sync-status.mjs` | Writes the review-status banner under each page title (second-agent check, human review) from the page's records. |
| `scripts/cite.mjs` | Prints the exact lines, quote, PR or timestamp to cite, so a citation is never written from memory. |
| `scripts/verify-packet.mjs`, `verify-stamp.mjs` | Build what the second agent is given; record its pass only if its report covers every item and all are supported. |
| `scripts/review.mjs` | A teammate records, at an interactive terminal, that they reviewed a page. |
| `scripts/ingest.mjs` | Runs an adapter and registers the source. |
| `scripts/lint-work.mjs` | Checks work artifacts and findings: sections, size, parents, citations of slim artifacts, criteria and evidence, approvals and checks that went out of date. `lint-kb` runs it too. [What it does and does not check](docs/lifecycle.md). |
| `scripts/work.mjs` | `new` scaffolds an artifact (validated id and kind), `list`, and `approve`, which records an owner's approval and only runs at a terminal. |
| `scripts/left-out.mjs` | Lists, mechanically, every block of an original that a slim artifact does not cite, sorted by whether it looks like a rule, limit or number. |
| `scripts/findings.mjs` | `new` raises a mismatch with both sides cited; `decide` records a person's decision and only runs at a terminal; regenerates `findings/index.md` and `kb/doc-vs-code.md`. |
| `scripts/scope-check.mjs` | Compares the files a change touched (read-only `gh pr view`, or `git diff --name-only`) with a brief's declared paths and the `kb/` pages that rest on them. |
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

`engine/AGENTS.md` is always on in a workspace. In short: **trust order** (code and config, then git history and PRs, tickets, meeting transcripts, human-written docs, AI-generated or undated docs last), **authority by question** (users and data for what the problem is, the approved artifact for what was intended, the code for what exists today; a difference between them is a **finding** that a person decides, never a quiet choice of side), **grounding** (a page holds only what a registered source states, each statement with a citation; no sources, no pages; the agent's own inferences are questions, not statements; chat answers say so when the sources do not answer; the agent never marks a page human-reviewed), **evidence labels** (Verified: every statement rests on code or history; Documented only) derived from the citations, **gaps go on the open-questions list** with a suggested person to ask rather than being guessed, and a **page style** built for readers (one-line summary, five-minute read, evidence at the bottom, one Mermaid diagram of a fixed type per page kind, about a dozen nodes at most, no secrets or personal data).

## What is and is not built

Built and exercised by `npm test` (see the count in CI) and by hand: `atlas init|upgrade|doctor`, `build-index`, `check-stale`, `lint-kb` (including the citation and diagram checks, with planted-error tests), `sync-status`, the packet/stamp/review records, the 1 -> 2 and 2 -> 3 migrations, `install.sh` (against a local git repository standing in for GitHub, under a throwaway HOME: install, second run, the refusals), `atlas self-update|list|add`, README refresh in `upgrade`, `lint-work`, `work`, `left-out`, `findings` and `scope-check` (each rule with a planted fault), placeholder refresh in `upgrade`, `ingest` with the repo, markdown, transcript and pdf adapters (the pdf adapter is tested with a stub `pdftotext`; see below), the templates, the demo workspace and the three GitHub workflows.

Written but **not exercised end to end**: the skills (they are instructions for an agent; the tests run their scripts, and `atlas-verify` was run once by a separate model on a planted-error page, see [docs/grounding.md](docs/grounding.md); `atlas-shape`, `atlas-brief`, `atlas-check` and `atlas-reconcile` were each run once by a separate model on a planted case, and `atlas-reconcile` twice after a fix, see [docs/lifecycle.md](docs/lifecycle.md); `atlas-ingest` and `atlas-onboard` (stages 1 and 2 only) were run by a separate model twice, following this README from the top on the fictional demo material, see [CHANGELOG.md](CHANGELOG.md); `atlas-ask` and `atlas-refresh`, onboarding stages 3 and 4, and the global `/atlas` skill were not run by an agent, and no agent has yet run the completeness check or the second-agent check on the onboarding pages), the real `pdftotext` path, `lint-kb --mermaid-cli` (needs the Mermaid CLI; only its absence is tested), and the `github-pr` adapter beyond input validation unless you have `gh` access to a repository.

**Planned, not built:** the Confluence, OneDrive/SharePoint and Rally adapters; all publishers (Confluence, docs site).

**Limits to know about:** the linter checks Mermaid *structure* only, so a passing lint does not mean a diagram renders. Frontmatter and config use a small YAML subset (see [engine/schema/README.md](engine/schema/README.md); anything outside it is rejected with a line number, never misread). Trust tiers and evidence labels are only as good as the review that follows: nothing here can verify that a claim is true. What a script, a second agent and a person each check, and what still gets through, is in [docs/grounding.md](docs/grounding.md).

## Security notes

Subprocesses always get argument arrays (never a shell string). `install.sh` validates its version, repository and paths before use, uses no sudo, edits no shell startup file, refuses to overwrite an `atlas` command, engine folder or Cursor skill that is not its own, and runs git without credentials (a logged-in `gh` is used only if that fails, for a private fork). Workspace names, source ids, repo names, URLs and dates are validated before use; `init`, `upgrade` and the adapters write only through a path-containment check that also refuses symlink escapes; `upgrade` refuses lock entries outside the engine-managed area. Credentials in remote URLs are stripped before anything is recorded; no tokens are read, logged or committed (`gh` keeps its own). The workspace template's `.gitignore` keeps `sources/exports/` and `.atlas/local.yaml` out of git, and `lint-kb` flags common token shapes. None of this makes it safe to put secrets in the knowledge base.

## Development

```bash
npm test            # node:test, no dependencies
npm run demo:check  # fails if examples/demo-workspace has drifted from the engine
npm run demo:sync   # refresh the demo's engine files after changing the engine
```

Releases are git tags `vX.Y.Z` matching `package.json`; see [CHANGELOG.md](CHANGELOG.md). A change to a file format bumps `engine/schema/version.json` and ships a migration (see [engine/schema/README.md](engine/schema/README.md)).
