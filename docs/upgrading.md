# Upgrading a workspace, and which files are engine-managed

## How `atlas upgrade` finds the engine

It does not download anything. **The engine is the checkout that `bin/atlas` lives in.** To move a workspace to v0.2.0, check that tag out in your `team-atlas` clone, then run its `bin/atlas upgrade <workspace>`. The command warns if the checkout has uncommitted changes or is not at a release tag, because then the version it stamps may not match a published release. It refuses to downgrade (a workspace pinned to 0.2.0 will not accept 0.1.0 files).

## Engine-managed files (replaced on upgrade)

The authoritative list is `.atlas/engine.lock.json` in the workspace (path -> content hash, written by `init` and `upgrade`). They are, and can only be, files under these workspace paths:

| Workspace path | Comes from |
|---|---|
| `AGENTS.md` | `engine/AGENTS.md` |
| `.cursor/skills/atlas-*/` | `engine/skills/` |
| `templates/` | `engine/templates/` |
| `scripts/` | `engine/scripts/` |
| `.atlas/adapters/`, `.atlas/publishers/` | `engine/adapters/`, `engine/publishers/` (docs) |
| `.atlas/schema/` | `engine/schema/` (without `migrations/`, which run from the engine, not the workspace) |

`upgrade` checks every path against this allow-list before it writes or deletes, even when the lock file lists something else, so a damaged or hostile lock file cannot reach team content.

## Team-owned files (never touched)

`kb/`, `roles/`, `sources/` (manifest, normalized, exports), `CHANGELOG.md`, `README.md`, `.github/workflows/`, `.gitignore`, and the team's values in `atlas.config.yaml`. The only lines of `atlas.config.yaml` the engine ever rewrites are `engine_version`, `schema_version` and the `sources:` block (when `ingest` registers a source); comments elsewhere are kept. One exception: a schema migration (none exist yet) may rewrite the file formats named in `engine/schema/README.md`; the upgrade prints what each migration did.

Files that come from `workspace-template/` (workflows, README, `.gitignore`, role paths) are copied once by `init` and are the team's from then on; when the engine's templates change, the engine CHANGELOG says what to copy over by hand.

## What an upgrade does

1. Reads the workspace lock and the engine checkout's version and schema version.
2. Computes the plan: files to add, update, remove (files the lock lists that the new engine no longer ships), unchanged. With `--check` it prints the plan and exits 1 if anything would change.
3. Saves any engine file that was **edited by hand** (its hash differs from the lock) under `.atlas/backup/<timestamp>/`, git-ignored, then replaces it.
4. Runs schema migrations from the workspace's `schema_version` to the engine's, in order (`engine/schema/migrations/NNNN-from-A-to-B.mjs`; there are none yet).
5. Restamps `engine_version` and `schema_version`, rewrites the lock, regenerates `kb/index.md`.
6. Leaves the result uncommitted. Review `git diff` and send it as a pull request.

If a migration fails part-way, the workspace is a git repository: `git checkout . && git clean -fd .atlas` returns it to where it was (the lock is written last, so `atlas doctor` also reports the half-applied state).
