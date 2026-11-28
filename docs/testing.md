# Testing the aik engine

## Commands

| Command | Role | Wall budget |
|---|---|---|
| `npm test` | **Release gate** — must pass before tagging `vX.Y.Z` | 180 seconds (enforced) |
| `npm run test:full` | Every engine test file | none (CI on PRs to `main`) |

Both use Node's built-in runner with a **120s timeout** and **concurrency 4** (override with `AIK_TEST_TIMEOUT_MS`, `AIK_TEST_CONCURRENCY`). On Node 20 and 22 the timeout applies to each test *file* as a whole, not to one test: a file that runs longer is reported as cancelled (`test timed out`). `install.test.mjs` (about 30s) and `grounding.test.mjs` (about 20s) are the slowest, and macOS CI runs four files at once on three cores, so a 30s limit failed both there. The timeout only catches hangs; speed is held by the gate's 180s wall-clock budget.

```bash
time npm test          # gate; fails if wall time > 180s even when tests pass
npm run test:full      # gate files plus slow / end-to-end coverage
```

The gate list lives in `test/suites.mjs` (`GATE_FILES`). The runner is `test/run-suite.mjs`. It starts the files in `SLOW_FIRST` (same file) before the others, so a long file does not start late and run alone at the end; keep that list in step with the slowest files.

## What belongs in the gate

The gate covers paths a release must not break:

- CLI: `init`, `add`, `list`, `status`, `doctor`, `upgrade` basics (`test/cli.test.mjs`, `test/install.test.mjs`)
- Config and manifest validation (`test/yaml-lite.test.mjs`, `test/sources.test.mjs`, `test/migration-0002.test.mjs`)
- Citations and lint core (`test/lint.test.mjs`, `test/grounding.test.mjs`)
- Installer and `aik update` against a local git stand-in (`test/install.test.mjs`); `aik update` across several workspaces, its exit code, idempotence and no git use in a workspace (`test/update.test.mjs`, fixtures in `test/install-helpers.mjs`)
- `aik ingest repo` with several repositories, by path and by `file://` URL of a local bare repository, ids, collisions, failures and exit status (`test/repo-ingest.test.mjs`; no real remote is ever cloned)
- `github-pr --since` against a stand-in `gh`, the skills' rule about unregistered repositories, and the workspace write lock: refusal, release, stale takeover, read-only commands (`test/pr-since-lock.test.mjs`)
- The write lock taken only after a confirmation (`work approve`, `own sign`, `adapters set`) and `aik ingest scan` for e-mail addresses and phone numbers (`test/lock-after-confirm.test.mjs`, `test/personal-data.test.mjs`)
- Choosing a workspace, `--ws`, `aik use`, `aik resolve` (`test/resolve.test.mjs`), the global Cursor skills and their one template (`test/global-skills.test.mjs`), and the `.aik/skills/` layout with the move from the old one on `aik upgrade` / `aik update` (`test/skill-layout.test.mjs`)
- README contract (`test/readme.test.mjs`), global `/aik` skill shape (`test/skills.test.mjs`), workflow files (`test/workflows.test.mjs`), Mermaid lint rules (`test/mermaid.test.mjs`), starter template (`test/add-starter.test.mjs`)

## What belongs in the full suite

Move new tests here unless they guard one of the gate paths above:

- Work lifecycle, explore, publish, render, adapters (consent, MCP, lint), ingest/sync integration, ownership, `aik run`, verify flow, README refresh on upgrade, placeholders

Tests must use throwaway directories (`test/helpers.mjs`), never write `~/.aik/workspaces.json` or `~/.aik/defaults.json` (set `AIK_HOME` to a temp dir; `test/helpers.mjs` also points `HOME` at a temp dir, so the global Cursor skills never land in the real `~/.cursor`), and must not depend on another `aik` on the developer's `PATH` (`minimalPath()` in helpers).

## Timing a single file

```bash
time node --test --test-timeout=120000 test/cli.test.mjs
```

## Releases

Tag only after `npm test` exits 0 within the wall budget. CI runs the gate on every push and pull request; pull requests targeting `main` also run `npm run test:full`.