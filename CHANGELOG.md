# Changelog

Engine releases, following [semver](https://semver.org). A workspace pins the release it was initialised or upgraded from (`engine_version` in `atlas.config.yaml`).
While the engine is 0.x, minor releases may change behaviour; each entry says what a workspace maintainer needs to do.

## 0.6.1 - 2026-11-15

README formatting only. No behaviour change, no schema change, no migration.

- **Both READMEs reformatted to be scanned.** Each step is a short bold title, its commands in a fenced `bash` block (one per line, so GitHub's copy button works), and a line or two on what you see. What you type in Cursor chat is in its own `text` block, labelled "Cursor chat (not the terminal)". Alternatives (the team has a workspace / nobody does) are two labelled blocks; parallel items (how to get each kind of material, which files are skipped or refused) are lists and tables; the intro is split into what atlas does, the four terms, requirements and status. Wording is shorter and plainer; no step, command or fact was added or removed. The engine README is 728 words (was 635) and a workspace's 539 (was 466) because fences and table rules count as words; the prose alone is about 100 words shorter in the engine README.
- **The opening steps of `docs/sources.md`, `docs/refresh.md` and `docs/publishing.md`** get the same treatment; the reference below them is unchanged.
- **Tests:** the README budgets are raised to 735 and 545 words; the command check now reads fenced blocks too; a new test checks that terminal commands sit in `bash` blocks and Cursor commands in labelled `text` blocks.
- `src/readme-history.json` records the 0.6.0 workspace README, so an unedited 0.6.0 README is refreshed on upgrade like the earlier ones.

Upgrading from 0.6.0: `atlas upgrade`. An unedited README is replaced; an edited one is left alone and reported.

## 0.6.0 - 2026-11-15

Everything runs from `atlas`, a role for people who design the solution, and a README that walks one newcomer from "I just joined" to "I am reading something useful".

- **`atlas <verb>` runs the workspace's scripts.** `status`, `ingest`, `sync`, `stale`, `lint`, `index`, `banners`, `cite`, `findings`, `work`, `review`, `publish` (and `atlas run <script>` for any other) work from the workspace or any folder inside it. The script that runs is **the workspace's own copy** (`scripts/<name>.mjs`), so what it does matches the engine version the workspace is on, never the installed engine's. Arguments pass through as an array (no shell), standard input and the exit status are the script's own, and the scripts that need a person at a terminal (`review`, `findings decide`, `work approve`) still refuse without one. Outside a workspace it says so in one line. `--workspace` naming the workspace you are in is accepted; naming another is refused (cd there). `atlas doctor` now takes `--skip-tools` and `--require-sources`. `node scripts/<name>.mjs` still works for someone who cloned a workspace without installing `atlas`.
- **Messages say what you typed.** Run through `atlas`, a script's follow-up hints and `--help` read `atlas ingest folder`; run directly they read `node scripts/ingest.mjs folder`. Where the next step is a slash command, the output says it is typed in Cursor chat, not the terminal (a slash command cannot be run from a terminal, and nothing pretends it can).
- **`atlas help`** fits one screen, grouped by what you are trying to do (set up, bring material in, catch up, keep current, share), with the Cursor slash commands beside the commands they pair with.
- **`atlas status`** reads the workspace (manifest, `sources/exports/`, pages, findings, the freshness check) and prints what it holds, where you are and the single next step, saying when that step is in Cursor chat. Read-only, no model, no network.
- **Role `solution-designer`** (system boundaries and integrations, key decisions and where they are recorded, data and contracts, cross-team dependencies, where design documents and code disagree): a reading path in the workspace template, a guide in `/atlas-onboard`. No schema change, no migration. **Upgrading leaves your `roles:` list and `roles/` alone**; to use the role in an existing workspace add `solution-designer` to `roles:` and create `roles/solution-designer.md` (copy it from the engine's `workspace-template/roles/`). The onboarding guide is engine-managed and arrives with the upgrade.
- **README rewritten around one worked example** (a developer or solution designer joining the fictional Pebble Pizza team): each step is one command or one thing to type in Cursor, what you see, what you now have; the four terms (workspace, source, page, finding) are defined where they first appear; it ends with what you get, including a real excerpt of the demo and its citation. 635 words in this README (was 444) and 466 in a workspace's (was 346); the detail stays in `docs/`. An unedited 0.5.0 README is refreshed on upgrade like the earlier ones.
- Found by having a model follow the README from the top, in a throwaway home (twice, see [docs/status.md](docs/status.md)): `atlas doctor --require-sources` was rejected although the docs showed it; `--workspace .` was refused although the scripts' help offers it; `--help` printed `node scripts/...` lines; one hint was garbled; the page template's glossary link example was only right for pages one folder down; the README did not say that a recording or slide deck is skipped or that a file holding a key is refused. The second run's wording findings are fixed too (a refused file is told to be edited "in this file", `atlas init` names the two ingest commands, `AGENTS.md` maps the verbs whose names differ from their scripts). Not changed, for you to decide: `atlas ingest markdown <file>` on a source that `ingest folder` had stored at `ai-or-undated` re-registers it at the single-file default `human-docs`; the skills still say `node scripts/...` (which always works, with or without `atlas`).

- **Licence and ownership.** The repository is released under the [Apache License 2.0](LICENSE) (`Copyright 2026 Cam Chau`, see [NOTICE](NOTICE)), with `CODEOWNERS`, a short [CONTRIBUTING](CONTRIBUTING.md) and an individual [CLA](CLA.md) (not yet enforced automatically; not lawyer-reviewed). These files live only at the repository root and in `.github/`: `atlas init` does not copy them into a workspace, so a team's workspace keeps its own licence and ownership. No change to the engine, the schema or a workspace; nothing to do on upgrade.

Upgrading from 0.5.x: `atlas self-update`, then `atlas upgrade` in each workspace. No schema change, no migration; nothing team-owned is overwritten.

## 0.5.0 - 2026-11-15

Bring in more kinds of material, send the knowledge base out in three ways, refresh it with one command, and a README that is a list of tasks.

- **Ingest by source type.** [docs/sources.md](docs/sources.md) gives two or three lines each for Confluence, OneDrive/SharePoint, Markdown, a code repo, pull requests, a recorded meeting and a transcript. Confluence and OneDrive stay "export, then ingest": no connectors, which would need tokens and a real instance to test against. A recording is transcribed first.
- **`node scripts/ingest.mjs folder [<dir>]`** ingests a folder of mixed files in one go (default `sources/exports/`), one report line per file. What it cannot tell it says per file and settles cautiously: no `--trust` means the lowest tier (`ai-or-undated`); a transcript with no date in its name gets the file's own date and says so; Word, slides, web pages, video and audio are skipped with the way to convert them; a file that looks like it holds a credential is refused. Safe to re-run. **`ingest.mjs locate <id> <path>`** registers where a code clone is on this machine.
- **`node scripts/publish.mjs markdown|pages|confluence`.** One-way copies of `kb/` and `roles/` (by default without `open-questions.md` and `doc-vs-code.md`), refusing unless `lint-kb` is clean and a second secrets scan passes, every page keeping its review banner. It builds and stops: nothing is pushed, no Pages setting changes, and the output says that on most GitHub plans a Pages site is public even when the repository is private. [docs/publishing.md](docs/publishing.md).
  - `pages` builds a static site from a template. The default is the engine's; a team's own is a folder in `publish/` (a template is data: HTML with placeholders, CSS, a few settings; never code). Markdown becomes HTML through a small renderer in the engine (no dependency; raw HTML is shown as text, comments dropped, only safe link schemes kept).
  - `confluence` is a dry run unless `--apply`; the token comes from the environment; it creates and updates only pages it created (recorded in `publish/confluence-state.json`) and marks them generated. **Not yet run against a real Confluence**: tested against a stand-in server only; Confluence Cloud assumed.
  - CI builds the demo into a site with the default and a team-supplied template and checks links, anchors, banners and footnotes.
- **`node scripts/sync-sources.mjs [--pull]`** is the first refresh step: it records each registered clone's current commit, fetches pull requests again, re-ingests export files that changed, says what it could not do (Confluence and OneDrive need re-exporting; a clone not pulled is only as new as its last pull), then lists the pages that cite what changed and the next steps. It does not pull or change a code repository unless `--pull` is given. The weekly stale-check issue points at the same steps.
- **README rewritten as a list of tasks** (install, onboard, add sources, refresh, publish): a few numbered one-line steps each and one link to a page in `docs/`. 3540 to 444 words in this README, 1979 to 346 in a workspace's. The mechanism, tables and caveats moved to `docs/`. [docs/status.md](docs/status.md) says what is and is not built and tested.
- New schema fields: `fetch_args` on a manifest entry (how a pull-request source is fetched again), `publish:` entries are strict. `.atlas/local.yaml` also records where each exported file was saved.
- Found by having a model follow the README from the top (twice, fresh each time; both finished): the README now says where commands run, how to copy files in, what to do with a refused file, to pull your clone first on refresh, and to commit and push a new workspace; `sync-sources` no longer lists files the folder ingest always skips as work to do and says that exit status 2 is not an error; the publish output says why `open-questions.md` and `doc-vs-code.md` are left out; and footnote numbers on a site keep their labels when a page's labels are not 1, 2, 3. Not fixed: the skills still take several lint rounds to get a page right, and a finding with a short quote is refused by the linter after `findings.mjs new` has written it.

Upgrading from 0.4.x: `atlas upgrade`. No schema change, no migration. `publish/` is team-owned; `docs-site` in a `publish:` list becomes `pages`. See [docs/upgrading.md](docs/upgrading.md).

## 0.4.0 - 2026-11-15

The way in: one command to install, and a README that starts with what to type.

- **`install.sh`**, fetched at a release tag and piped to bash. It checks Node 18.17+ and git, puts the engine in `~/.atlas/engine`, links `atlas` at `~/.local/bin/atlas`, installs one global Cursor skill (`/atlas`) in `~/.cursor/skills/atlas`, and prints the next step. It says what it will do first (`--dry-run` stops there), uses no sudo, edits no shell startup file (it prints the PATH line instead), is safe to run twice, pins a release (`ATLAS_VERSION` or `--version` to choose another), and stops without changing anything if an `atlas` that is not ours, a `~/.cursor/skills/atlas` that is not ours, or a foreign `~/.atlas/engine` exists. The engine is fetched without credentials (the repository is public); a logged-in `gh` is a fallback for a private fork. macOS, Linux and WSL; not native Windows. [docs/install.md](docs/install.md).
- **`atlas self-update [--to vX.Y.Z] [--check]`** moves the installed engine to the latest release (it refuses local changes and does not touch an engine outside `~/.atlas`) and refreshes the `/atlas` skill, then lists workspaces still on an older engine.
- **`atlas list` and `atlas add`**: a small record (`~/.atlas/workspaces.json`: name, team, folder, date; nothing else) of the workspaces `atlas init` or `atlas add` saw, with the engine each is on. `init` records the workspace it creates.
- **The global `/atlas` skill** is a front door, not a second engine: outside a workspace it explains atlas, finds a workspace or creates one with `atlas init`, and says which folder to open; inside one it hands over to that workspace's own `atlas-*` skills. The nine workspace skills stay in each workspace.
- **README rewritten as a guide**: what this is in a few sentences, then seven numbered steps to onboard to a team (install, get the team's workspace - clone it if it exists, create it only if not, one workspace per team - open it in Cursor, ingest, onboard, ask, share), each with what you should see. Reference (scripts, adapters, upgrade mechanics, what is and is not built) moved below a divider. The workspace README has the same treatment, for a new member and for a current member.
- **`atlas upgrade` refreshes an unedited `README.md`**, by the rule used for placeholder pages: only when it is exactly what an engine release wrote (hash in the lock, `rendered`) or matches an earlier template everywhere outside its name, team, version and date slots. An edited README is left alone and reported. The new README states no version or date, so it does not go stale.
- Found by having a model follow the guide from the top (twice): the guide now says warnings about optional tools are fine, that the code clone can be in any folder, that transcripts need their meeting date, what happens when a second agent cannot be started; the onboarding skill skips sources already in the manifest and explains how to register a clone for an existing workspace; findings take their citations from `cite.mjs`; `AGENTS.md` says a lead-in paragraph and a "See [x](y)" line need a citation.

Upgrading from 0.3.x: `atlas upgrade` as usual. No schema change, no migration. An unedited README is refreshed; an edited one is left alone. To install the engine the new way, run the install command in the README (it will not touch workspaces).

## 0.3.0 - 2026-11-15

A way of working on top of the knowledge base: people own intent and decisions, agents produce detail and check it, and a mismatch between layers becomes a finding a person closes. Written for any cross-functional team (product, design, engineering, quality, data, operations), not for one role. [docs/lifecycle.md](docs/lifecycle.md) has the whole picture, including what each check does and does not cover.

- **Seven stages** (discover, define, design, build, verify, release, learn) and **nine artifact kinds** (opportunity, epic, feature, story, design-note, brief per role, check, release-note, outcome), kept short by budgets (about 300 words for a human-owned artifact, 600 for a brief) that warn rather than block. Stages, kinds, budgets and sections are config (`lifecycle:` in `atlas.config.yaml`), not code.
- **Tiers** (small, medium, high): the agent proposes, a person confirms; high needs a design-note.
- **`WORKING-AGREEMENT.md`** (one page, engine-managed) and an authority-by-question section in `AGENTS.md` that replaces "the code wins".
- **Slimming that cannot quietly lose or invent:** `atlas-shape` rewrites a long original so that every line cites it word for word; `left-out.mjs` lists, mechanically, every block of the original that the slim version does not cite; a second agent checks the list for completeness (`atlas-verify`). Each artifact gets its own `left-out-<artifact>.md`.
- **Findings:** `findings/F-NNNN.md`, one per mismatch, both sides cited; only a person at a terminal can decide one (`findings.mjs decide`). Generated `findings/index.md` and `kb/doc-vs-code.md`.
- **New skills:** `atlas-shape`, `atlas-brief`, `atlas-check`, `atlas-reconcile`. `atlas-refresh`, `atlas-ask`, `atlas-ingest` and `atlas-onboard` now file findings instead of silently choosing a side.
- **New scripts:** `lint-work` (also run by `lint-kb`), `work` (new, list, approve), `left-out`, `findings`, `scope-check` (change against its brief; read-only `gh`/`git`). Schema version 3 with migration `0002`; `work.schema.json` and `finding.schema.json`.
- **`atlas upgrade` refreshes unedited placeholder pages** and never touches one a team has written in; `--check` shows them.
- Domain-specific examples in the engine docs were made neutral. The demo workspace now carries one work item through every stage from deliberately bloated originals.

Upgrading from 0.2.x: `git checkout v0.3.0` in your engine clone, then `atlas upgrade`. Nothing in `kb/` is rewritten; see [docs/upgrading.md](docs/upgrading.md) for the migration and the placeholder pages.

## 0.2.0 - 2026-11-15

Grounding: a claim without a checkable source can no longer get into the knowledge base unnoticed, and a reader can see how far each page has been checked. This does not (and cannot) guarantee that a model never states something untrue; [docs/grounding.md](docs/grounding.md) says what each layer checks and what still gets through.

- **Citations on every statement.** Footnote citations to code (file and lines at a commit), to documents and PRs (lines or number, plus a verbatim quote) and to transcripts (timestamp, plus a quote). Templates, `AGENTS.md` and the skills use them.
- **`lint-kb` enforces them:** uncited units, citations that do not resolve, quotes not word for word in the source, a normalized source edited after ingest, code citations at the wrong commit, diagram boxes and arrows that no cited statement names, inferred statements (strict mode), a "verified" page resting on a document. In CI, code citations are reported as unchecked, not passed; `--require-checked` enforces them where clones are registered.
- **New skill `atlas-verify`** with `verify-packet.mjs` and `verify-stamp.mjs`: a separate agent judges each statement and diagram element against the cited text; unsupported ones are removed or become questions; the pass is recorded with a hash of the page. `atlas-onboard`, `atlas-ask` and `atlas-refresh` run it before proposing anything.
- **Strict inference mode, on by default** (`grounding.inference: forbid`): inferences become open-questions entries. `label` keeps labelled inferences.
- **Grounding rules for chat answers** and **no sources, no content** (`atlas-onboard` writes no page without a registered source; `doctor --require-sources`).
- **Review status is visible:** a generated banner under each page title and a line in the index say whether a second agent and a person have checked the page; the page text hash makes any later edit show as "changed since". Agents never set human review (`scripts/review.mjs` needs an interactive terminal).
- New scripts: `sync-status`, `cite`, `verify-packet`, `verify-stamp`, `review`. `ingest` records `normalized_hash`. Role guides keep counts, rankings and judgements out of `kb/` pages.
- Schema version 2 with migration `0001-from-1-to-2.mjs`; the demo workspace is rewritten to comply.

Upgrading from 0.1.x: run `atlas upgrade`, then expect `lint-kb` to fail on every filled-in page until it is re-cited (see [docs/upgrading.md](docs/upgrading.md)). Nothing in `kb/` is rewritten for you. `git checkout v0.2.0` in your engine clone first.

## 0.1.0 - 2026-11-15

First working draft.

- CLI: `atlas init`, `atlas upgrade [--check]`, `atlas doctor`.
- Skills: `atlas-onboard`, `atlas-ask`, `atlas-ingest`, `atlas-refresh`; always-on agent rules in `engine/AGENTS.md`.
- Scripts: `build-index`, `check-stale`, `lint-kb`, `ingest`, `doctor`. Dependency-free Node (18+).
- Adapters implemented: repo, markdown, pdf (needs `pdftotext`), transcript, github-pr (needs `gh`). Docs only (not implemented): confluence, onedrive, rally.
- Publishers: contract documented; none implemented.
- Templates: page, flow, component, decision. Schemas: config, manifest, frontmatter (schema version 1; no migrations yet).
- Workspace template with lint-on-PR and weekly freshness workflows; a fictional demo workspace.

Upgrading: nothing to do; this is the first release.
