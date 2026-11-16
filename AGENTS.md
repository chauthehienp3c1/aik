# aik engine repository — agent map

Open-source engine for team knowledge-base workspaces (Cursor skills, scripts, templates, `aik` CLI). No customer content lives here; `examples/demo-workspace` is fictional.

## Layout

| Path | Purpose |
|---|---|
| `bin/aik`, `src/` | Installed CLI (`init`, `upgrade`, `doctor`, `list`, `add`, `self-update`, workspace verbs) |
| `engine/` | Shipped into workspaces on `init` / `upgrade` (skills, scripts, schema, templates) |
| `global/skills/aik/` | Machine-wide `/aik` skill (installed by `install.sh`) |
| `test/` | `node:test` suites; see **Test budget** below |
| `install.sh` | One-time machine install |
| `docs/` | Maintainer and workspace-shipped guides |

## Build and test

```bash
npm test              # release gate (≤3 min wall, critical paths only)
npm run test:full     # all test/*.test.mjs files
npm run demo:check    # demo workspace in sync with engine
```

## Test budget

- **`npm test` is the release gate** — must finish in **≤180s** wall time and exit 0 before any `vX.Y.Z` tag.
- **Gate** files are listed in `test/suites.mjs`; they cover CLI core, config/manifest, lint/citations, install/self-update, README contract. Details: [docs/testing.md](docs/testing.md).
- **New tests** default to the full suite unless they protect a gate path; edit `test/suites.mjs` deliberately when promoting a test into the gate.
- **`npm run test:full`** runs gate + slow end-to-end tests (publish, explore, work, adapters, …). PRs to `main` run both in CI.
- Tests use `test/helpers.mjs` temp dirs and `minimalPath()` so a developer's installed `aik` is never picked up.
- Check timing: `time npm test` or `time node --test --test-timeout=30000 test/<file>.test.mjs`.

## Releases

Bump `package.json`, update `CHANGELOG.md`, run **`npm test` only** (not `test:full` alone), tag `vX.Y.Z`, push tag. See [docs/reference.md](docs/reference.md) § Development.

## Gotchas

- `node --test` with no file list is not used — always go through `test/run-suite.mjs`.
- Schema changes: bump `engine/schema/version.json` and ship a migration.
- Engine-managed files in workspaces are listed in `.aik/engine.lock.json`; engine edits ship via `aik upgrade`, not hand-edits in customer workspaces.