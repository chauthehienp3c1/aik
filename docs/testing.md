# Testing the aik engine

## Commands

| Command | Role | Wall budget |
|---|---|---|
| `npm test` | **Release gate** — must pass before tagging `vX.Y.Z` | 180 seconds (enforced) |
| `npm run test:full` | Every engine test file | none (CI on PRs to `main`) |

Both use Node's built-in runner with a **30s per-test timeout** and **concurrency 4** (override with `AIK_TEST_TIMEOUT_MS`, `AIK_TEST_CONCURRENCY`).

```bash
time npm test          # gate; fails if wall time > 180s even when tests pass
npm run test:full      # gate files plus slow / end-to-end coverage
```

The gate list lives in `test/suites.mjs` (`GATE_FILES`). The runner is `test/run-suite.mjs`.

## What belongs in the gate

The gate covers paths a release must not break:

- CLI: `init`, `add`, `list`, `status`, `doctor`, `upgrade` basics (`test/cli.test.mjs`, `test/install.test.mjs`)
- Config and manifest validation (`test/yaml-lite.test.mjs`, `test/sources.test.mjs`, `test/migration-0002.test.mjs`)
- Citations and lint core (`test/lint.test.mjs`, `test/grounding.test.mjs`)
- Installer and `self-update` against a local git stand-in (`test/install.test.mjs`)
- Choosing a workspace, `--ws`, `aik use`, `aik resolve` (`test/resolve.test.mjs`), the global Cursor skills and their one template (`test/global-skills.test.mjs`), and the `.aik/skills/` layout with the `aik upgrade` move from the old one (`test/skill-layout.test.mjs`)
- README contract (`test/readme.test.mjs`), global `/aik` skill shape (`test/skills.test.mjs`), workflow files (`test/workflows.test.mjs`), Mermaid lint rules (`test/mermaid.test.mjs`), starter template (`test/add-starter.test.mjs`)

## What belongs in the full suite

Move new tests here unless they guard one of the gate paths above:

- Work lifecycle, explore, publish, render, adapters (consent, MCP, lint), ingest/sync integration, ownership, `aik run`, verify flow, README refresh on upgrade, placeholders

Tests must use throwaway directories (`test/helpers.mjs`), never write `~/.aik/workspaces.json` or `~/.aik/defaults.json` (set `AIK_HOME` to a temp dir; `test/helpers.mjs` also points `HOME` at a temp dir, so the global Cursor skills never land in the real `~/.cursor`), and must not depend on another `aik` on the developer's `PATH` (`minimalPath()` in helpers).

## Timing a single file

```bash
time node --test --test-timeout=30000 test/cli.test.mjs
```

## Releases

Tag only after `npm test` exits 0 within the wall budget. CI runs the gate on every push and pull request; pull requests targeting `main` also run `npm run test:full`.