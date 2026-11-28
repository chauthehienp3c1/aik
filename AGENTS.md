# aik engine repository — agent map

Open-source engine for team knowledge-base workspaces (Cursor skills, scripts, templates, `aik` CLI). No customer content lives here; `examples/demo-workspace` is fictional.

## Layout

| Path | Purpose |
|---|---|
| `bin/aik`, `bin/install`, `src/` | Installed CLI (`init`, `upgrade`, `doctor`, `list`, `add`, `use`, `resolve`, `update`, workspace verbs). `bin/install` maintains `AIK_SRC_DIR` and runs `install.sh` with `AIK_INSTALL_SOURCE` (no curl). `src/engine-release.mjs` + `src/update-state.mjs`: short HTTP download, git fallback (`AIK_SRC_DIR`, `AIK_REPO_URL`), staged engine install (`AIK_INSTALL_ENGINE_ONLY`). Workspace scripts include `index` / `search`. `src/update.mjs` hands over to the NEW `bin/aik` (`update --after-move`) for commands and workspaces; `src/resolve.mjs`; `src/globalskills.mjs`; `src/globalrules.mjs` (the always-applied professional-work rule: Cursor `~/.cursor/rules/aik-professional-work.mdc`, Claude Code `~/.claude/rules/aik-professional-work.md` only if `~/.claude` exists, OpenAI Codex a marker-delimited block in `$CODEX_HOME` (default `~/.codex`)`/AGENTS.md` only if that home exists and no non-empty `AGENTS.override.md` does (handled as bytes: text outside the block is never touched; nothing is written past 24 KiB or for a symlink, hard link or malformed marker), Google Antigravity `~/.gemini/config/rules/aik-professional-work.md` with `trigger: always_on` only if `~/.gemini` exists; home paths in `src/home.mjs`, per-target renderers in `renderRule`; run by `install.sh`, `aik update` (and `aik update --force` to overwrite foreign Cursor rule files and skill folders and re-pin engine-managed workspace files with no backup (not edited `README.md` or `kb/` pages); Codex only forces the marked block, never the whole `AGENTS.md`), and `aik init` from the installed engine, which installs global Cursor commands too) |
| `src/convert/`, `src/ingest-mixed.mjs`, `src/ingest-cli.mjs`, `src/default-workspace.mjs`, `src/uninstall.mjs`, `src/engine-deps.mjs` | `aik ingest <item...>` (the mixed form; `ingest folder|repo|...` still goes to the workspace's own script, see `INGEST_SUBCOMMANDS`): `convert/` turns .docx .xlsx .pdf .html .zip and web pages into Markdown + a gap list (npm libraries, loaded lazily through `need()`); `ingest-mixed` classifies each item, checks (secrets, batch cap) and then stages the files under `<ws>/.aik/added/` (git-excluded, outside the folder `ingest folder` reads; the origin of each staged name is in `.aik/added-origins.json`, which deleting staging does not lose) and calls the WORKSPACE's pinned `ingestFolder` / `ingestRepos`; `default-workspace` creates `~/aik-knowledge` (`AIK_KNOWLEDGE_DIR`) when none exists; `uninstall` keeps workspaces by default; `engine-deps` runs `npm ci --omit=dev` (install.sh, `aik update`) |
| `engine/` | Shipped into workspaces on `init` / `upgrade` / `update` (skills land at `.aik/skills/<verb>/`, scripts, schema, templates). Repo structural inventory: `engine/scripts/lib/repo-inventory.mjs`, extractors under `engine/scripts/lib/inventory/`, contract in `docs/reference-inventory.md`; `aik coverage` is `engine/scripts/coverage.mjs`. |
| `global/skills/aik/`, `global/router.template.md` | Machine-wide `/aik` front door and the one template the nineteen `/aik-<verb>` routers are generated from (installed by `install.sh`, `aik update`, and `aik init` from the installed engine) |
| `global/rules/`, `global/standards/professional-work/` | The one always-applied rule (core, ~50 lines, `{{standards_dir}}` token) and what it reads on demand: `standard.md`, five playbooks (engineering-artifacts with `samples/`, code-review, design-and-build, knowledge-work, change-and-versioning with `samples/`), `engineering-checks.md`, `stack-checks.md`. Each rule lives in one file; `test/global-rules.test.mjs` fails on a repeated sentence, a second severity scale or a dead path |
| `test/` | `node:test` suites; see **Test budget** below |
| `install.sh`, `bin/install` | Machine install (primary: `git clone … && bash bin/install` on main; curl is optional). `aik update` defaults to main; `--release` / `--to` for tags. npm blocked → `depsStatus: degraded` in `update-state.json` |
| `docs/` | Maintainer and workspace-shipped guides |

## Build and test

```bash
npm test              # release gate (≤90s wall, critical paths only)
npm run test:full     # gate + extra tests (≤240s wall)
npm run demo:check    # demo workspace in sync with engine
```

## Test budget

- **`npm test` is the release gate** — must finish in **≤90s** wall time and exit 0 before any `vX.Y.Z` tag (`test/run-suite.mjs`; override with `AIK_GATE_WALL_SEC`).
- **Gate** files are listed in `test/suites.mjs`; they cover CLI core, config/manifest, lint/citations, install/update, README contract. Details: [docs/testing.md](docs/testing.md).
- **New tests** default to the full suite unless they protect a gate path; edit `test/suites.mjs` deliberately when promoting a test into the gate. Keep new tests fast: no network I/O, no real remote `git clone`, unless listed in `test/slow-allowlist.json` with owner approval.
- **`npm run test:full`** runs gate + slow end-to-end tests (publish, explore, work, adapters, …). Wall budget **240s** (`AIK_FULL_WALL_SEC`). PRs to `main` run both in CI.
- Tests use `test/helpers.mjs` temp dirs and `minimalPath()` so a developer's installed `aik` is never picked up.
- **Timings:** each file prints as `test/foo.test.mjs: 12.3s`; on wall-budget failure the runner lists the ten slowest files. One file: `time node --test --test-timeout=120000 test/<file>.test.mjs`.

## Libraries

The engine (not the workspaces) has runtime npm dependencies, pinned exactly in `package.json` and `package-lock.json`, with `overrides` for `uuid` and `unzipper` (so `npm audit --omit=dev` is clean and no dependency of undeclared licence is installed). Changing one: `npm install --save-exact <pkg>`, then `npm audit --omit=dev` and a licence check (permissive only). Tests set `AIK_SKIP_DEPS=1` and `AIK_TEST=1` (`test/helpers.mjs`; the skip is honoured only with both), so nothing reaches the npm registry, and CI runs `npm ci` before the tests; `test/engine-deps.test.mjs` uses a stand-in `npm`. Fixtures for the converters are built in memory (`test/convert-fixtures.mjs`), never committed. Web tests use a server on 127.0.0.1 through the url adapter's test-only hook (`allowLoopbackHttp`), or a stub `transport`/`resolve` (address rules: `test/url-guard.test.mjs`); the command line cannot fetch plain http. The url adapter connects only through `guardedLookup` (resolve, require every address public, connect to that address).

## Releases

Bump `package.json`, update `CHANGELOG.md`, run **`npm test` only** (not `test:full` alone), tag `vX.Y.Z`, push tag. See [docs/reference.md](docs/reference.md) § Development.

## Gotchas

- `node --test` with no file list is not used — always go through `test/run-suite.mjs`.
- Schema changes: bump `engine/schema/version.json` and ship a migration.
- Engine-managed files in workspaces are listed in `.aik/engine.lock.json`; engine edits ship via `aik update` (or `aik upgrade <dir>` for one workspace), not hand-edits in customer workspaces.
- The professional-work files are English prose. Keep one severity scale (Blocking / Important / Minor / Question), state each rule once (core rule, standard, a playbook or the shared checks), and keep the samples consistent with each other (`AUTH-1nn` illustrative tracker IDs, `BR-AUTH-001.nn` requirements, named error codes). Never ship a master prompt. The standard and samples are tool- and lifecycle-neutral: a tracker is named only on the one examples line that also names Jira (`test/global-rules.test.mjs` fails on any other Rally mention under `global/`). Rule files in `~/.cursor` / `~/.claude` / `~/.gemini` are ours only with the `aik-global-rule` marker, and in Codex's `AGENTS.md` only the marked block is; tests pass temp dirs (and a temp `CODEX_HOME`), assert only on aik's own output, never on whole-home contents (CI runners write other files into HOME), and never touch the real home.
- Skill instruction text lives in `engine/skills/aik-<verb>/` and ships to `.aik/skills/<verb>/`. Never put a skill with an `aik-` name where Cursor scans (`.cursor/skills/`) in a workspace: it would hide the global command of the same name. A new verb needs only its `engine/skills/aik-<verb>/SKILL.md` (and an entry in `AIK_VERBS` in `engine/scripts/lib/skill-layout.mjs`, which a test checks): its router is generated.
- Changing a file under `engine/scripts/` or `docs/` that ships to workspaces changes the demo workspace: run `npm run demo:sync` (the `demo:check` gate test fails otherwise). `aik help` must stay within 35 lines of at most 100 characters (`test/run.test.mjs`).
- Tests set `HOME` and `AIK_HOME` to temp folders (`test/helpers.mjs`); anything that reads `~/.cursor` or `~/.aik` must take them from the environment.