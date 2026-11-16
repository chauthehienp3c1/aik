# aik engine repository — agent map

Open-source engine for team knowledge-base workspaces (Cursor skills, scripts, templates, `aik` CLI). No customer content lives here; `examples/demo-workspace` is fictional.

## Layout

| Path | Purpose |
|---|---|
| `bin/aik`, `src/` | Installed CLI (`init`, `upgrade`, `doctor`, `list`, `add`, `use`, `resolve`, `update`, workspace verbs). Workspace scripts include `corpus-index` / `search` (FTS over `sources/normalized/` and `kb/` at `.aik/index.db`; `aik index` / `aik search`; kb page list stays `aik kb-index`). `src/update.mjs` moves the engine, hands over to the NEW `bin/aik` (`update --after-move`, hidden) for the commands and the workspace pass; `src/resolve.mjs` picks the workspace (`--ws`, `AIK_WORKSPACE`, context, folder, `aik use` default, the only one); `src/globalskills.mjs` installs the machine-wide skills |
| `engine/` | Shipped into workspaces on `init` / `upgrade` / `update` (skills land at `.aik/skills/<verb>/`, scripts, schema, templates) |
| `global/skills/aik/`, `global/router.template.md` | Machine-wide `/aik` front door and the one template the twelve `/aik-<verb>` routers are generated from (installed by `install.sh` and `aik update`) |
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
- **Gate** files are listed in `test/suites.mjs`; they cover CLI core, config/manifest, lint/citations, install/update, README contract. Details: [docs/testing.md](docs/testing.md).
- **New tests** default to the full suite unless they protect a gate path; edit `test/suites.mjs` deliberately when promoting a test into the gate.
- **`npm run test:full`** runs gate + slow end-to-end tests (publish, explore, work, adapters, …). Enforces **180s** wall + **60s** per file unless `test/slow-allowlist.json` has an owner-approved row. PRs to `main` run both in CI.
- Tests use `test/helpers.mjs` temp dirs and `minimalPath()` so a developer's installed `aik` is never picked up.
- Check timing: `time npm test` or `time node --test --test-timeout=120000 test/<file>.test.mjs`.

## Releases

Bump `package.json`, update `CHANGELOG.md`, run **`npm test` only** (not `test:full` alone), tag `vX.Y.Z`, push tag. See [docs/reference.md](docs/reference.md) § Development.

## Gotchas

- `node --test` with no file list is not used — always go through `test/run-suite.mjs`.
- Schema changes: bump `engine/schema/version.json` and ship a migration.
- Engine-managed files in workspaces are listed in `.aik/engine.lock.json`; engine edits ship via `aik update` (or `aik upgrade <dir>` for one workspace), not hand-edits in customer workspaces.
- Skill instruction text lives in `engine/skills/aik-<verb>/` and ships to `.aik/skills/<verb>/`. Never put a skill with an `aik-` name where Cursor scans (`.cursor/skills/`) in a workspace: it would hide the global command of the same name. A new verb needs only its `engine/skills/aik-<verb>/SKILL.md` (and an entry in `AIK_VERBS` in `engine/scripts/lib/skill-layout.mjs`, which a test checks): its router is generated.
- Tests set `HOME` and `AIK_HOME` to temp folders (`test/helpers.mjs`); anything that reads `~/.cursor` or `~/.aik` must take them from the environment.