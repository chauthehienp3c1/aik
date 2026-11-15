# Upgrading a workspace, and which files are engine-managed

## How `atlas upgrade` finds the engine

It does not download anything. **The engine is the checkout that `bin/atlas` lives in.** To move a workspace to a release, make the engine that release (installed with `install.sh`: `atlas self-update`; your own clone: check the tag out), then run `atlas upgrade <workspace>`. The command warns if the checkout has uncommitted changes or is not at a release tag, because then the version it stamps may not match a published release. It refuses to downgrade (a workspace pinned to 0.3.0 will not accept 0.2.0 files).

## Engine-managed files (replaced on upgrade)

The authoritative list is `.atlas/engine.lock.json` in the workspace (path -> content hash, written by `init` and `upgrade`). They are, and can only be, files under these workspace paths:

| Workspace path | Comes from |
|---|---|
| `AGENTS.md` | `engine/AGENTS.md` |
| `.cursor/skills/atlas-*/` | `engine/skills/` |
| `templates/` | `engine/templates/` |
| `scripts/` | `engine/scripts/` |
| `.atlas/adapters/`, `.atlas/publishers/` | `engine/adapters/`, `engine/publishers/` (docs) |
| `.atlas/docs/` | `docs/` (the five task pages a workspace README links to) |
| `.atlas/schema/` | `engine/schema/` (without `migrations/`, which run from the engine, not the workspace) |

`upgrade` checks every path against this allow-list before it writes or deletes, even when the lock file lists something else, so a damaged or hostile lock file cannot reach team content.

## Team-owned files (never touched)

`kb/`, `roles/`, `sources/` (manifest, normalized, exports), `publish/` (a team's own site templates and the Confluence record), `CHANGELOG.md`, `README.md`, `.github/workflows/`, `.gitignore`, and the team's values in `atlas.config.yaml`. The only lines of `atlas.config.yaml` the engine ever rewrites are `engine_version`, `schema_version` and the `sources:` block (when `ingest` registers a source); comments elsewhere are kept. One exception: a schema migration may rewrite the file formats named in `engine/schema/README.md`; the upgrade prints what each migration did.

Files that come from `workspace-template/` (workflows, README, `.gitignore`, role paths) are copied once by `init` and are the team's from then on; when the engine's templates change, the engine CHANGELOG says what to copy over by hand.

## What an upgrade does

1. Reads the workspace lock and the engine checkout's version and schema version.
2. Computes the plan: files to add, update, remove (files the lock lists that the new engine no longer ships), unchanged. With `--check` it prints the plan and exits 1 if anything would change.
3. Saves any engine file that was **edited by hand** (its hash differs from the lock) under `.atlas/backup/<timestamp>/`, git-ignored, then replaces it.
4. Runs schema migrations from the workspace's `schema_version` to the engine's, in order (`engine/schema/migrations/NNNN-from-A-to-B.mjs`).
5. Restamps `engine_version` and `schema_version`, rewrites the lock, refreshes the review-status banner of every page (`sync-status`), and regenerates `kb/index.md`.
6. Leaves the result uncommitted. Review `git diff` and send it as a pull request.

If a migration fails part-way, the workspace is a git repository: `git checkout . && git clean -fd .atlas` returns it to where it was (the lock is written last, so `atlas doctor` also reports the half-applied state).

## Upgrading from 0.1.x to 0.2.0 (schema 1 to 2)

0.2.0 adds claim-level citations, which existing pages do not have, so **this upgrade will make `lint-kb` fail on every filled-in page until it is re-cited.** That is deliberate: it is the check doing its job on content written without it. The migration (`0001-from-1-to-2.mjs`) does only what is safe to do mechanically:

- adds `grounding: { inference: forbid }` to `atlas.config.yaml` (strict mode; set `label` to keep labelled inferences);
- records `normalized_hash` for each source in `sources/manifest.yaml` from the normalized files **as they are now**, and sets the manifest's `schema_version: 2`. This trusts the files as found: if one was hand-edited before the upgrade, re-ingest it from the original;
- adds `.atlas/verify/` to `.gitignore`;
- **lists** the filled-in pages that have no citations and the pages marked `evidence: inferred`, so you know what to re-cite. It does not touch their text and does not invent citations.

After the upgrade, run `/atlas-refresh` (re-cite each statement from the current sources, remove what no source supports, turn inferences into open questions) and then `/atlas-verify` on each page. `sync-status` adds the review banner to every page right away, saying plainly that nothing has been checked by a second agent or a person. Existing pages are drafts until then.

## Upgrading from 0.2.x to 0.3.0 (schema 2 to 3)

0.3.0 adds the way of working ([lifecycle.md](lifecycle.md)). Nothing in `kb/` is rewritten and `lint-kb` does not start failing on existing pages. `atlas upgrade` does these things:

- copies the new engine files (`WORKING-AGREEMENT.md`, four skills, `templates/work/`, `lint-work`, `work`, `left-out`, `findings`, `scope-check` and two schemas) and replaces the changed ones, saving any hand-edited engine file under `.atlas/backup/`;
- runs migration `0002-from-2-to-3.mjs`: adds a commented-out `lifecycle:` block to `atlas.config.yaml` (nothing changes until you uncomment and edit it), creates `work/` with a README and `findings/` with `.gitkeep`, and **lists** a hand-written `kb/doc-vs-code.md` if you have one (it is not rewritten; `findings.mjs index` will not overwrite it);
- refreshes **placeholder pages**, see below.

**Placeholder pages.** A page still saying `status: placeholder` is replaced with the new template wording only when its text is byte-for-byte (line endings aside) a placeholder an engine release shipped: the hash is in `.atlas/engine.lock.json` (workspaces initialised from 0.3.0 on) or in the engine's `src/placeholder-history.json` (the v0.1.0 and v0.2.0 pages). An edited placeholder, and any page whose status is not `placeholder`, is left alone and listed in the output. A page the template ships that the workspace does not have is never created. `atlas upgrade --check` shows what would be refreshed.

After the upgrade: run `node scripts/lint-work.mjs`, and read `AGENTS.md` and `WORKING-AGREEMENT.md` (they are replaced; the authority section changed from "code wins" to authority by question).

## Upgrading from 0.3.x to 0.4.0 (schema 3, no migration)

0.4.0 changes no file format, so there is no migration and `lint-kb` is unaffected. The upgrade copies the new engine files and does one more thing: **it refreshes `README.md` if it is provably untouched.** The README is rendered once by `atlas init` and is the team's from then on, so an engine release that improves it used to leave every workspace on the old one. The rule is the one used for placeholder pages:

- the README is replaced only if its text (line endings aside) is **exactly what an engine release wrote**: the hash `init` or a previous upgrade recorded in `.atlas/engine.lock.json` under `rendered`, **or** it equals an earlier release's README template (`src/readme-history.json` in the engine: v0.1.0, v0.2.0, v0.3.0) in every character outside the `{{name}}`, `{{team}}`, version, date and URL slots, with each slot holding a plausible value (the workspace's own name and team, a version number, a date);
- anything else (one word changed, a section added, a different title) is a README the team has edited. It is left alone, and the upgrade says so (the current template is `workspace-template/README.md` in the engine, to copy from by hand);
- a README that does not exist is not created; a README already equal to the new one is skipped; `--check` reports a pending refresh.

The new README states no engine version or date, so it does not go stale at the next release. The upgrade writes nothing outside the workspace.

## Upgrading from 0.4.x to 0.5.0 (schema 3, no migration)

No file format changes and no migration. Run `atlas upgrade` and then `atlas doctor`.

- **New engine files.** `scripts/publish.mjs`, `scripts/sync-sources.mjs`, `.atlas/publishers/pages/default/` (the default site template) and `.atlas/docs/` (task pages: sources, refresh, publishing, status, workspace) arrive with the usual scripts. `.atlas/docs/` is a new engine-managed folder.
- **Team-owned, never touched:** `publish/`, where a team keeps a site template (`node scripts/publish.mjs template <name>` creates one) and, after a Confluence publish, `publish/confluence-state.json`.
- **`publish:` in `atlas.config.yaml` is now checked strictly.** Targets are `markdown`, `pages` and `confluence`; `docs-site` (which never did anything) is now `pages`, and `lint` names an entry it does not understand. Add `include`, `exclude`, `out`, `template` as wanted; Confluence also takes `base_url`, `space`, `parent`, `title_prefix`.
- **The README is not refreshed** if the team edited it. The 0.5.0 README is much shorter; the template is `workspace-template/README.md` in the engine, to copy by hand. An unedited one is replaced as in 0.4.0.
- **`.gitignore`** is the team's and is not changed. New workspaces ignore `_site/` and `_markdown/` (publish output); add them by hand if you do not want to commit a generated copy.
- Nothing publishes by itself, and nothing in the weekly workflow changes: its issue now points at `node scripts/sync-sources.mjs` because the issue text comes from `check-stale.mjs`.

## Upgrading from 0.5.x to 0.6.0 (schema 3, no migration)

No file format changes and no migration. Run `atlas upgrade` and then `atlas doctor`.

- **New engine files.** `scripts/status.mjs` and `scripts/lib/cli-hint.mjs` (what `atlas status` and the `atlas <verb>` hints use). The other scripts change only in the follow-up hints they print and in `--help`; `atlas <verb>` runs the workspace's own copy, so a workspace that has not been upgraded has no `status` yet (`atlas status` says so and names `atlas upgrade`).
- **Team-owned, never touched:** `roles/`, and the `roles:` list in `atlas.config.yaml`. New workspaces list `solution-designer` and get `roles/solution-designer.md`; an existing one does not. To add it, put `solution-designer` in `roles:` and copy `workspace-template/roles/solution-designer.md` from the engine to `roles/`. The onboarding role guide for it arrives with the upgrade.
- **The README** is replaced only if it is an unedited release README (as above); the 0.5.0 one counts. The new one is built around a worked example and uses `atlas <verb>`; `node scripts/<script>.mjs` still works.

## Upgrading from 0.6.0 to 0.6.1 (schema 3, no migration)

No behaviour change. Run `atlas upgrade`. The workspace README and the task pages in `.atlas/docs/` are reformatted; the content is the same. An unedited 0.6.0 README is replaced (as above); an edited one is left alone and reported.

## Upgrading from 0.6.1 to 0.7.0 (schema 3, no migration)

No file format changes and no migration. Run `atlas upgrade` and then `atlas doctor`.

- **New engine files:** the `atlas-explore` skill, `scripts/explore.mjs` and `scripts/lib/explore-state.mjs`, and `.atlas/docs/explore.md`. `atlas status` and `atlas help` also change (status suggests `/atlas-explore` once an orientation exists and nothing is stale; the `atlas-onboard` skill records the role it is told).
- **`.gitignore` is the team's and is not changed.** New workspaces list `.atlas/explore/` (a person's progress in `/atlas-explore`: per person, never committed). In an older workspace the first write of that file adds the line to your clone's own ignore list (`.git/info/exclude`) and says so; it will not write a progress file git would offer for commit. To do it for everyone, add `.atlas/explore/` to `.gitignore`.
- **The README** is replaced only if it is an unedited release README (as above); the 0.6.1 one counts. Edited ones are left alone and reported.

## Upgrading from 0.7.0 to 0.8.0 (schema 3, no migration)

No file format changes that need a migration and nothing is switched on. Run `atlas upgrade` and then `atlas doctor`.

- **New:** an optional `adapters:` block in `atlas.config.yaml` (and in `.atlas/local.yaml`), `atlas adapters`, and the adapter contract in `.atlas/adapters/README.md`. Without the block every source is manual, exactly as before.
- **Upgrade never touches** the `adapters:` block, the root `adapters/` folder (a team's own skills) or `.cursor/mcp.json`, and never enables or sets up a connector. If this release has one your workspace has not met, `upgrade` prints one line saying so and stops there.
- **`.gitignore` is the team's and is not changed.** New workspaces list `.cursor/mcp.json` (one person's MCP servers; never committed). In an older workspace atlas will not edit a `.cursor/mcp.json` that git tracks, and for one it does not track it adds the line to your clone's own ignore list (`.git/info/exclude`) before writing. To do it for everyone, add `.cursor/mcp.json` to `.gitignore`. The commented `adapters:` example in the new template config is not added to an existing config; the engine README and `.atlas/adapters/README.md` show it.
- **The README** is replaced only if it is an unedited release README (as above); the 0.7.0 one counts. Edited ones are left alone and reported.
