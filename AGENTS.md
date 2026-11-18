# aik engine repository — agent map

Open-source engine for team knowledge-base workspaces (Cursor skills, scripts, templates, `aik` CLI). No customer content lives here; `examples/demo-workspace` is fictional.

## Layout

| Path | Purpose |
|---|---|
| `bin/aik`, `bin/install`, `src/` | Installed CLI (`init`, `upgrade`, `doctor`, `list`, `add`, `use`, `resolve`, `update`, workspace verbs). `bin/install` maintains `AIK_SRC_DIR` and runs `install.sh` with `AIK_INSTALL_SOURCE` (no curl). `src/engine-release.mjs` + `src/update-state.mjs`: short HTTP download, git fallback (`AIK_SRC_DIR`, `AIK_REPO_URL`), staged engine install (`AIK_INSTALL_ENGINE_ONLY`). Workspace scripts include `index` / `search`. `src/update.mjs` hands over to the NEW `bin/aik` (`update --after-move`) for commands and workspaces; `src/resolve.mjs`; `src/globalskills.mjs`; `src/globalrules.mjs` (the always-applied professional-work rule: Cursor `~/.cursor/rules/aik-professional-work.mdc`, Claude Code `~/.claude/rules/aik-professional-work.md` only if `~/.claude` exists; run by `install.sh`, `aik update`, and `aik init` only from the installed engine) |
| `engine/` | Shipped into workspaces on `init` / `upgrade` / `update` (skills land at `.aik/skills/<verb>/`, scripts, schema, templates). Repo structural inventory: `engine/scripts/lib/repo-inventory.mjs`, extractors under `engine/scripts/lib/inventory/`, contract in `docs/reference-inventory.md`; `aik coverage` is `engine/scripts/coverage.mjs`. |
| `global/skills/aik/`, `global/router.template.md` | Machine-wide `/aik` front door and the one template the thirteen `/aik-<verb>` routers are generated from (installed by `install.sh` and `aik update`) |
| `global/rules/`, `global/standards/professional-work/` | The one always-applied rule (core, ~50 lines, `{{standards_dir}}` token) and what it reads on demand: `standard.md`, three playbooks (engineering-artifacts with `samples/`, code-review, design-and-build), `engineering-checks.md`, `stack-checks.md`. Each rule lives in one file; `test/global-rules.test.mjs` fails on a repeated sentence, a second severity scale or a dead path |
| `test/` | `node:test` suites; see **Test budget** below |
| `install.sh`, `bin/install` | Machine install (`curl \| bash`, or git clone + `bin/install`) |
| `docs/` | Maintainer and workspace-shipped guides |

## Build and test

```bash
npm test              # release gate (≤90s wall, critical paths only)
npm run test:full     # gate + extra tests (≤180s wall)
npm run demo:check    # demo workspace in sync with engine
```

## Test budget

- **`npm test` is the release gate** — must finish in **≤90s** wall time and exit 0 before any `vX.Y.Z` tag (`test/run-suite.mjs`; override with `AIK_GATE_WALL_SEC`).
- **Gate** files are listed in `test/suites.mjs`; they cover CLI core, config/manifest, lint/citations, install/update, README contract. Details: [docs/testing.md](docs/testing.md).
- **New tests** default to the full suite unless they protect a gate path; edit `test/suites.mjs` deliberately when promoting a test into the gate. Keep new tests fast: no network I/O, no real remote `git clone`, unless listed in `test/slow-allowlist.json` with owner approval.
- **`npm run test:full`** runs gate + slow end-to-end tests (publish, explore, work, adapters, …). Wall budget **180s** (`AIK_FULL_WALL_SEC`). PRs to `main` run both in CI.
- Tests use `test/helpers.mjs` temp dirs and `minimalPath()` so a developer's installed `aik` is never picked up.
- **Timings:** each file prints as `test/foo.test.mjs: 12.3s`; on wall-budget failure the runner lists the ten slowest files. One file: `time node --test --test-timeout=120000 test/<file>.test.mjs`.

## Releases

Bump `package.json`, update `CHANGELOG.md`, run **`npm test` only** (not `test:full` alone), tag `vX.Y.Z`, push tag. See [docs/reference.md](docs/reference.md) § Development.

## Gotchas

- `node --test` with no file list is not used — always go through `test/run-suite.mjs`.
- Schema changes: bump `engine/schema/version.json` and ship a migration.
- Engine-managed files in workspaces are listed in `.aik/engine.lock.json`; engine edits ship via `aik update` (or `aik upgrade <dir>` for one workspace), not hand-edits in customer workspaces.
- The professional-work files are English prose. Keep one severity scale (Blocking / Important / Minor / Question), state each rule once (core rule, standard, a playbook or the shared checks), and keep the samples consistent with each other (`AUTH-1nn` Rally IDs, `BR-AUTH-001.nn` requirements, named error codes). Never ship a master prompt. Rule files in `~/.cursor` / `~/.claude` are ours only with the `aik-global-rule` marker; tests pass temp dirs, never the real home.
- Skill instruction text lives in `engine/skills/aik-<verb>/` and ships to `.aik/skills/<verb>/`. Never put a skill with an `aik-` name where Cursor scans (`.cursor/skills/`) in a workspace: it would hide the global command of the same name. A new verb needs only its `engine/skills/aik-<verb>/SKILL.md` (and an entry in `AIK_VERBS` in `engine/scripts/lib/skill-layout.mjs`, which a test checks): its router is generated.
- Tests set `HOME` and `AIK_HOME` to temp folders (`test/helpers.mjs`); anything that reads `~/.cursor` or `~/.aik` must take them from the environment.