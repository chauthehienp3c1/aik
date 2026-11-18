# Keeping aik current: `aik update`, and what an upgrade replaces

## One command: `aik update`

```bash
aik update              # the engine, the Cursor commands, and every workspace in `aik list`
aik update --check      # only report
aik update -f|--force   # overwrite every aik-owned global file and every engine-managed workspace file (no .aik/backup); not README.md or kb/ team edits
aik update --no-workspaces
```

One run moves the installed engine to the latest release, installs or refreshes the global Cursor commands (`/aik` and the twelve `/aik-<verb>`) and the always-applied professional-work rule (`~/.cursor/rules/aik-professional-work.mdc`; and, only when the tool's folder exists, `~/.claude/rules/aik-professional-work.md` for Claude Code, a marked block in `~/.codex/AGENTS.md` (or `$CODEX_HOME`) for OpenAI Codex, and `~/.gemini/config/rules/aik-professional-work.md` for Google Antigravity) from the **new** engine, and then upgrades every workspace in the record (`aik list`) with exactly the logic and safety of `aik upgrade`, described below. Nobody has to run `aik upgrade` in a workspace, and an upgrade is not a required pull request: **the changed engine-managed files are left uncommitted in the workspace's repository, so commit them when convenient** (a team that wants to review them can still send them as a pull request). `aik update` never runs git in a workspace: it does not commit, push, stage or switch branches, and the repository's `.git` is not written to.

Per workspace it prints one line: `upgraded from X to Y`, `refreshed N engine changes at engine Y` (the version matched but engine files had drifted), `already current`, or `skipped, <reason>`. A recorded folder that is gone, is not a workspace, has no engine lock, is already on a *newer* engine than the one installed, or fails does not stop the others. **Exit status:** 0 when the engine and every workspace are in order; 1 when any workspace was skipped or failed, or the engine step failed (`--check` exits 0 unless the engine step fails). Fix or `aik add` / re-record the folder it names and run it again.

It is idempotent. When the engine is already current it still brings a lagging workspace level and restores a missing global command, and a second run changes nothing. The Cursor commands come from the new engine in the same run because, after replacing the engine, the command starts the new `bin/aik` for that part (an internal `--after-move` flag; it is not for people).

A workspace that is not in `aik list` yet (a fresh clone of an older workspace) is not touched: record it with `aik add <folder>` and run `aik update`, or run `aik upgrade <folder>` for that one alone.

### The one-time path for a machine that still has 0.9.x (no `aik update` yet)

An engine older than 0.11.0 has the command `aik self-update`, which moves the engine and refreshes only `/aik`. 0.11.0 was never preceded by a tag `v0.10.0`, so such a machine goes straight to 0.11.0. Once, run both:

```bash
aik self-update   # the OLD code: moves the engine to 0.11.0; it prints advice about `aik upgrade` and a pull request, which is out of date
aik update        # the NEW code: installs the other eleven /aik-<verb> commands and upgrades every workspace in `aik list`
```

After that only `aik update` exists (`self-update` is removed, with no alias). Running the installer again also moves the engine and installs all twelve commands, but it does not touch workspaces. This path was run by hand against a real 0.9.3 engine under a throwaway HOME (see [status.md](status.md)): `self-update` moved 0.9.3 to 0.11.0 and installed only `/aik`; the first `aik update` installed the other eleven and upgraded both recorded workspaces; the second changed nothing.

## How `aik upgrade` finds the engine

`aik upgrade <workspace>` is the single-workspace form that `aik update` repeats for every recorded one. It does not download anything. **The engine is the checkout that `bin/aik` lives in.** To move a workspace to a release, make the engine that release (installed with `install.sh`: `aik update`; your own clone: check the tag out), then run `aik upgrade <workspace>`. The command warns if the checkout has uncommitted changes or is not at a release tag, because then the version it stamps may not match a published release. It refuses to downgrade (a workspace pinned to 0.3.0 will not accept 0.2.0 files).

## Engine-managed files (replaced on upgrade)

The authoritative list is `.aik/engine.lock.json` in the workspace (path -> content hash, written by `init` and `upgrade`). They are, and can only be, files under these workspace paths:

| Workspace path | Comes from |
|---|---|
| `AGENTS.md` | `engine/AGENTS.md` |
| `.aik/skills/<verb>/` | `engine/skills/aik-<verb>/` (before 0.10.0: `.cursor/skills/aik-<verb>/`) |
| `templates/` | `engine/templates/` |
| `scripts/` | `engine/scripts/` |
| `.aik/adapters/`, `.aik/publishers/` | `engine/adapters/`, `engine/publishers/` (docs) |
| `.aik/docs/` | `docs/` (the five task pages a workspace README links to) |
| `.aik/schema/` | `engine/schema/` (without `migrations/`, which run from the engine, not the workspace) |

`upgrade` checks every path against this allow-list before it writes or deletes, even when the lock file lists something else, so a damaged or hostile lock file cannot reach team content.

## Team-owned files (never touched)

`kb/`, `roles/`, `sources/` (manifest, normalized, exports), `publish/` (a team's own site templates and the Confluence record), `CHANGELOG.md`, `README.md`, `.github/workflows/`, `.gitignore`, and the team's values in `aik.config.yaml`. The only lines of `aik.config.yaml` the engine ever rewrites are `engine_version`, `schema_version` and the `sources:` block (when `ingest` registers a source); comments elsewhere are kept. One exception: a schema migration may rewrite the file formats named in `engine/schema/README.md`; the upgrade prints what each migration did.

Files that come from `workspace-template/` (workflows, README, `.gitignore`, role paths) are copied once by `init` and are the team's from then on; when the engine's templates change, the engine CHANGELOG says what to copy over by hand.

## What an upgrade does

1. Reads the workspace lock and the engine checkout's version and schema version.
2. Computes the plan: files to add, update, remove (files the lock lists that the new engine no longer ships), unchanged. With `--check` it prints the plan and exits 1 if anything would change.
3. Saves any engine file that was **edited by hand** (its hash differs from the lock) under `.aik/backup/<timestamp>/`, git-ignored, then replaces it.
4. Runs schema migrations from the workspace's `schema_version` to the engine's, in order (`engine/schema/migrations/NNNN-from-A-to-B.mjs`).
5. Restamps `engine_version` and `schema_version`, rewrites the lock, refreshes the review-status banner of every page (`sync-status`), and regenerates `kb/index.md`.
6. Leaves the result uncommitted, and runs no git command that writes. Review `git diff` and commit when convenient (a team may review it as a pull request if it wants).

If a migration fails part-way, the workspace is a git repository: `git checkout . && git clean -fd .aik` returns it to where it was (the lock is written last, so `aik doctor` also reports the half-applied state).

## Upgrading from 0.1.x to 0.2.0 (schema 1 to 2)

0.2.0 adds claim-level citations, which existing pages do not have, so **this upgrade will make `lint-kb` fail on every filled-in page until it is re-cited.** That is deliberate: it is the check doing its job on content written without it. The migration (`0001-from-1-to-2.mjs`) does only what is safe to do mechanically:

- adds `grounding: { inference: forbid }` to `aik.config.yaml` (strict mode; set `label` to keep labelled inferences);
- records `normalized_hash` for each source in `sources/manifest.yaml` from the normalized files **as they are now**, and sets the manifest's `schema_version: 2`. This trusts the files as found: if one was hand-edited before the upgrade, re-ingest it from the original;
- adds `.aik/verify/` to `.gitignore`;
- **lists** the filled-in pages that have no citations and the pages marked `evidence: inferred`, so you know what to re-cite. It does not touch their text and does not invent citations.

After the upgrade, run `/aik-refresh` (re-cite each statement from the current sources, remove what no source supports, turn inferences into open questions) and then `/aik-verify` on each page. `sync-status` adds the review banner to every page right away, saying plainly that nothing has been checked by a second agent or a person. Existing pages are drafts until then.

## Upgrading from 0.2.x to 0.3.0 (schema 2 to 3)

0.3.0 adds the way of working ([lifecycle.md](lifecycle.md)). Nothing in `kb/` is rewritten and `lint-kb` does not start failing on existing pages. `aik upgrade` does these things:

- copies the new engine files (`WORKING-AGREEMENT.md`, four skills, `templates/work/`, `lint-work`, `work`, `left-out`, `findings`, `scope-check` and two schemas) and replaces the changed ones, saving any hand-edited engine file under `.aik/backup/`;
- runs migration `0002-from-2-to-3.mjs`: adds a commented-out `lifecycle:` block to `aik.config.yaml` (nothing changes until you uncomment and edit it), creates `work/` with a README and `findings/` with `.gitkeep`, and **lists** a hand-written `kb/doc-vs-code.md` if you have one (it is not rewritten; `findings.mjs index` will not overwrite it);
- refreshes **placeholder pages**, see below.

**Placeholder pages.** A page still saying `status: placeholder` is replaced with the new template wording only when its text is byte-for-byte (line endings aside) a placeholder an engine release shipped: the hash is in `.aik/engine.lock.json` (workspaces initialised from 0.3.0 on) or in the engine's `src/placeholder-history.json` (the v0.1.0 and v0.2.0 pages). An edited placeholder, and any page whose status is not `placeholder`, is left alone and listed in the output. A page the template ships that the workspace does not have is never created. `aik upgrade --check` shows what would be refreshed.

After the upgrade: run `node scripts/lint-work.mjs`, and read `AGENTS.md` and `WORKING-AGREEMENT.md` (they are replaced; the authority section changed from "code wins" to authority by question).

## Upgrading from 0.3.x to 0.4.0 (schema 3, no migration)

0.4.0 changes no file format, so there is no migration and `lint-kb` is unaffected. The upgrade copies the new engine files and does one more thing: **it refreshes `README.md` if it is provably untouched.** The README is rendered once by `aik init` and is the team's from then on, so an engine release that improves it used to leave every workspace on the old one. The rule is the one used for placeholder pages:

- the README is replaced only if its text (line endings aside) is **exactly what an engine release wrote**: the hash `init` or a previous upgrade recorded in `.aik/engine.lock.json` under `rendered`, **or** it equals an earlier release's README template (`src/readme-history.json` in the engine: v0.1.0, v0.2.0, v0.3.0) in every character outside the `{{name}}`, `{{team}}`, version, date and URL slots, with each slot holding a plausible value (the workspace's own name and team, a version number, a date);
- anything else (one word changed, a section added, a different title) is a README the team has edited. It is left alone, and the upgrade says so (the current template is `workspace-template/README.md` in the engine, to copy from by hand);
- a README that does not exist is not created; a README already equal to the new one is skipped; `--check` reports a pending refresh.

The new README states no engine version or date, so it does not go stale at the next release. The upgrade writes nothing outside the workspace.

## Upgrading from 0.4.x to 0.5.0 (schema 3, no migration)

No file format changes and no migration. Run `aik update` and then `aik doctor`.

- **New engine files.** `scripts/publish.mjs`, `scripts/sync-sources.mjs`, `.aik/publishers/pages/default/` (the default site template) and `.aik/docs/` (task pages: sources, refresh, publishing, status, workspace) arrive with the usual scripts. `.aik/docs/` is a new engine-managed folder.
- **Team-owned, never touched:** `publish/`, where a team keeps a site template (`node scripts/publish.mjs template <name>` creates one) and, after a Confluence publish, `publish/confluence-state.json`.
- **`publish:` in `aik.config.yaml` is now checked strictly.** Targets are `markdown`, `pages` and `confluence`; `docs-site` (which never did anything) is now `pages`, and `lint` names an entry it does not understand. Add `include`, `exclude`, `out`, `template` as wanted; Confluence also takes `base_url`, `space`, `parent`, `title_prefix`.
- **The README is not refreshed** if the team edited it. The 0.5.0 README is much shorter; the template is `workspace-template/README.md` in the engine, to copy by hand. An unedited one is replaced as in 0.4.0.
- **`.gitignore`** is the team's and is not changed. New workspaces ignore `_site/` and `_markdown/` (publish output); add them by hand if you do not want to commit a generated copy.
- Nothing publishes by itself, and nothing in the weekly workflow changes: its issue now points at `node scripts/sync-sources.mjs` because the issue text comes from `check-stale.mjs`.

## Upgrading from 0.5.x to 0.6.0 (schema 3, no migration)

No file format changes and no migration. Run `aik update` and then `aik doctor`.

- **New engine files.** `scripts/status.mjs` and `scripts/lib/cli-hint.mjs` (what `aik status` and the `aik <verb>` hints use). The other scripts change only in the follow-up hints they print and in `--help`; `aik <verb>` runs the workspace's own copy, so a workspace that has not been upgraded has no `status` yet (`aik status` says so and names `aik upgrade`).
- **Team-owned, never touched:** `roles/`, and the `roles:` list in `aik.config.yaml`. New workspaces list `solution-designer` and get `roles/solution-designer.md`; an existing one does not. To add it, put `solution-designer` in `roles:` and copy `workspace-template/roles/solution-designer.md` from the engine to `roles/`. The onboarding role guide for it arrives with the upgrade.
- **The README** is replaced only if it is an unedited release README (as above); the 0.5.0 one counts. The new one is built around a worked example and uses `aik <verb>`; `node scripts/<script>.mjs` still works.

## Upgrading from 0.6.0 to 0.6.1 (schema 3, no migration)

No behaviour change. Run `aik update`. The workspace README and the task pages in `.aik/docs/` are reformatted; the content is the same. An unedited 0.6.0 README is replaced (as above); an edited one is left alone and reported.

## Upgrading from 0.6.1 to 0.7.0 (schema 3, no migration)

No file format changes and no migration. Run `aik update` and then `aik doctor`.

- **New engine files:** the `aik-explore` skill, `scripts/explore.mjs` and `scripts/lib/explore-state.mjs`, and `.aik/docs/explore.md`. `aik status` and `aik help` also change (status suggests `/aik-explore` once an orientation exists and nothing is stale; the `aik-onboard` skill records the role it is told).
- **`.gitignore` is the team's and is not changed.** New workspaces list `.aik/explore/` (a person's progress in `/aik-explore`: per person, never committed). In an older workspace the first write of that file adds the line to your clone's own ignore list (`.git/info/exclude`) and says so; it will not write a progress file git would offer for commit. To do it for everyone, add `.aik/explore/` to `.gitignore`.
- **The README** is replaced only if it is an unedited release README (as above); the 0.6.1 one counts. Edited ones are left alone and reported.

## Upgrading from 0.7.0 to 0.8.0 (schema 3, no migration)

No file format changes that need a migration and nothing is switched on. Run `aik update` and then `aik doctor`.

- **New:** an optional `adapters:` block in `aik.config.yaml` (and in `.aik/local.yaml`), `aik adapters`, and the adapter contract in `.aik/adapters/README.md`. Without the block every source is manual, exactly as before.
- **Upgrade never touches** the `adapters:` block, the root `adapters/` folder (a team's own skills) or `.cursor/mcp.json`, and never enables or sets up a connector. If this release has one your workspace has not met, `upgrade` prints one line saying so and stops there.
- **`.gitignore` is the team's and is not changed.** New workspaces list `.cursor/mcp.json` (one person's MCP servers; never committed). In an older workspace aik will not edit a `.cursor/mcp.json` that git tracks, and for one it does not track it adds the line to your clone's own ignore list (`.git/info/exclude`) before writing. To do it for everyone, add `.cursor/mcp.json` to `.gitignore`. The commented `adapters:` example in the new template config is not added to an existing config; the engine README and `.aik/adapters/README.md` show it.
- **The README** is replaced only if it is an unedited release README (as above); the 0.7.0 one counts. Edited ones are left alone and reported.

## Upgrading from 0.11.x to 0.12.0 (schema 3, no migration)

`aik publish pages` (the plain-HTML site) is **gone, with no compatibility layer**: the site is now a Docusaurus site, `aik publish site`. Run `aik update`. The update removes the old template files (`.aik/publishers/pages/`, `pages.md`, `pages-workflow.yml`), delivers the bundled Docusaurus template under `.aik/publishers/docusaurus/` and the new `aik-config` schema. What a team has to look at:

- **`aik.config.yaml`:** a `publish:` entry with `target: pages` (and its `template: <name>`) is no longer valid; change it to `target: site`. The `template:` value is now `default`, `{ repo: owner/name, commit: <sha> }` or `{ path: <folder> }`, not the name of a folder under `publish/`. Without one, the first `aik publish site` asks and records it.
- **A team's own HTML template** under `publish/<name>/` is not used any more. A new template is a Docusaurus project that meets the contract in `.aik/publishers/docusaurus.md`; see [publishing.md](publishing.md).
- **Needs Node.js 20+ and npm** on the machine that builds the site (`aik doctor` warns when a site is configured and they are missing). npm runs the template's code during the build.
- **`.gitignore`:** new workspaces ignore `.aik/site/` (the build folder, with `node_modules`); the first `aik publish site` in an older workspace makes that clone ignore it (`.git/info/exclude`). The old `_site/` line is no longer in the template.
- Deploying is `aik publish site --deploy`: terminal only, a typed repository name, a `gh-pages` branch, and no repository setting changed.

## Upgrading from 0.11.2 to 0.11.3 (schema 3, no migration)

No file format changes. Run `aik update`. New workspaces list `engineering-manager` in `roles:` and get `roles/engineering-manager.md`; **an existing workspace keeps its own `roles:` list and roles files** (they are the team's). To add the role by hand, put `engineering-manager` in `roles:` of `aik.config.yaml` and copy `workspace-template/roles/engineering-manager.md` from the engine to `roles/`; the onboarding guide for it is already delivered by the update, and `/aik-onboard` also adds it when a person picks it. The write lock's stale limit is now thirty minutes, and `work approve`, `own sign` and `adapters set` take the lock only after you confirm.

## Upgrading from 0.12.1 to 0.12.2 (schema 3, no migration)

No file format changes. Run `aik update`. New workspaces list `product-owner` and `stakeholder` in `roles:` and get `roles/product-owner.md` and `roles/stakeholder.md`; **an existing workspace keeps its own `roles:` list and roles files** (they are the team's). To add either role by hand, put its id in `roles:` of `aik.config.yaml` and copy the matching file from `workspace-template/roles/` in the engine to `roles/`; the onboarding guide for it is delivered by the update, and `/aik-onboard` offers it when the role is in `roles:`.

## Upgrading from 0.9.x to 0.10.0 and 0.11.0 (schema 3, no migration)

No file format changes and no migration. 0.10.0 was merged to the main branch but never tagged or released, so a 0.9.x machine goes straight to 0.11.0, which holds everything below plus `aik update`. Follow [the one-time path above](#the-one-time-path-for-a-machine-that-still-has-09x-no-aik-update-yet), then run `aik doctor`.

- **The skills moved.** The instruction text of the eleven skills now lives at `.aik/skills/<verb>/` (`SKILL.md` plus companion files such as `onboard/role-guides.md`), still engine-managed, still pinned to the workspace's engine version and listed in `.aik/engine.lock.json`. Cursor does not scan `.aik/`. `aik update` (or `aik upgrade`) adds `.aik/skills/` and removes the engine's old `.cursor/skills/aik-*` files (one that you edited by hand is saved under `.aik/backup/` first, as for any engine file). It touches nothing else in `.cursor/`: your own skills, rules and `mcp.json` stay. `aik upgrade --check` shows the plan.
- **Why.** Cursor lists neither skill when two share a folder name, so a workspace's nested `aik-onboard` would hide the machine-wide `/aik-onboard` command that works from any folder. The same name now exists in one place only.
- **Until a workspace is updated** it still works: `/aik-<verb>` finds it and, finding no `.aik/skills/`, follows its nested copy and says an upgrade is due. `aik status` and `aik doctor` point out the old copies, because Cursor shows a nested one instead of the global command of the same name. A workspace whose engine is too old to have a skill at all (`/aik-own` arrived in 0.9.3) has no copy of it: the command says `aik update` is needed and stops.
- **The global commands.** The installer, `aik update`, and `aik init` (installed engine only; from a clone one line says skills are skipped) install `/aik` and one `/aik-<verb>` command per verb. `aik doctor` warns when a command is missing; `aik update` fixes it. `aik update -f` / `--force` overwrites foreign or hand-edited Cursor rule files and skill folders with no `.aik/backup/`; `aik update --check -f` (or `--force`) reports only and writes nothing.
- **The professional-work rule.** The installer and `aik update` also install one always-applied rule (`aik init` does too, but only when run from the installed engine in `~/.aik/engine`; from a clone it prints one line saying so) for Cursor (and for Claude Code, Codex and Antigravity when their folder exists; for Codex only a marked block in your own `AGENTS.md`, and nothing while a non-empty `AGENTS.override.md` exists). The output names each tool: installed, refreshed, already current, skipped, overridden or left alone. Under `--force`, Codex still never deletes or replaces the whole `AGENTS.md`; it only rewrites a valid aik block when the file is editable. It reaches people who already have aik with the next tagged release that contains it, because `aik update` moves to the latest release. `aik update --check` only reports what it would write; a rule file that is not ours is left alone; `aik doctor` warns when the rule is missing or out of date. Nothing in a workspace changes, so there is no schema bump and no migration. Details and removal: [install.md](install.md).
- **Which workspace.** `--ws <name>`, `AIK_WORKSPACE`, `aik use`, `aik resolve`, and the order in which a workspace is chosen from outside it are in [reference.md](reference.md#choosing-a-workspace).
- **Agents without the global commands** (a cloud or remote agent, a teammate without aik installed) follow the table in the workspace's `AGENTS.md`, which names each verb's file under `.aik/skills/`.
- **The README** is replaced only if it is an unedited release README (as above); the 0.9.x one counts. It no longer asks for the workspace folder to be opened in Cursor. Edited ones are left alone and reported.

## Upgrading from 0.19.x to 0.20.0 (schema 5, no migration)

No file format changes and no migration. Run `aik update` and then `aik doctor`.

- **`roles:` in `aik.config.yaml` and the `roles/` folder are now unused.** They are team-owned and never deleted or rewritten by an update. The engine accepts the key and checks nothing against it; page `roles:` tags and `owner_role` are free text. `roles/*.md` files a workspace still has are not published (publish defaults to `kb/**`); lint still checks their links.
- **To drop them:** delete the `roles:` list from `aik.config.yaml` and `git rm -r roles/`, remove `roles/**` from any `publish:` `include:`, and run `aik lint` and `aik publish site` to confirm. Nothing requires it.
- **Reading paths** are no longer files. Ask `/aik ask where do I start as a <role>` and the path is generated in chat from the `kb/` pages that exist.
- **Skills** infer the person's field and role and say it in one line. The `aik onboard mark chunk` command is replaced by `mark topic "<name>"`; an older progress file with `chunks` is still read. A workspace copy of the skills that has not been updated still calls `mark chunk` until `aik update` refreshes `.aik/skills/`.
- **The published site** loses the "Reading paths" category and gains an "Ask in Cursor" block. Republish to see it.
- **Page structure:** templates are optional starting points, and `learn.mjs check` no longer requires a section order or an `erDiagram`; its grounding checks are unchanged.
