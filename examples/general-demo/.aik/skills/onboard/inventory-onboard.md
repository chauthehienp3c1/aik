# Inventory, coverage, and the depth page plan

Read this at **Inventory and coverage** (after intake, before Stage 1). Contract: `docs/reference-inventory.md` in the engine (shipped to workspaces on `aik update`; until then, treat the inventory file shape below as normative).

## Ensure inventories exist

For each `type: repo` source in `sources/manifest.yaml`:

1. Open `sources/inventory/<id>.json` (or run `aik sync` / re-ingest when the engine provides inventory — **do not run `aik update` yourself**).
2. If the file is missing and the manifest shows a clone path in `.aik/local.yaml`, tell the person the exact command: `node scripts/ingest.mjs repo <clone-path-or-url>` or `node scripts/sync-sources.mjs` (whichever the workspace README names), then stop until inventory exists.
3. If `notes` contains `no inventory: no clone`, say so: reference-only repos have empty inventories until someone registers a clone (`node scripts/ingest.mjs locate <id> <path>`).

## Run coverage (baseline)

When `aik coverage --json` works (unreleased engine; after `aik update`):

```bash
aik coverage --json > .aik/onboard/coverage-baseline.json
node scripts/onboard.mjs mark coverage baseline --file .aik/onboard/coverage-baseline.json
```

When the command is missing (older engine), tell the person: **`aik update` is required for coverage metrics** on this workspace's engine; continue without baseline numbers until then. Do not guess percentages.

Re-run coverage after major page writes, save to `.aik/onboard/coverage-latest.json`, and `mark coverage latest --file …`.

Default completion threshold is **80% cited on each high-value kind** that has inventory items. Overall document-line % and bulk inventory kinds (`config-key`, `env-*`, `readme-heading`, `npm-script`, dependencies, …) are **informational only** (no pass/fail). Each high-value kind must meet the threshold **or** every uncited item of that kind appears on a depth page under **Not covered yet** with a reason. Kind list: `engine/scripts/lib/high-value-kinds.mjs` (same list in `aik coverage`, onboard status, and this doc).

```bash
node scripts/onboard.mjs mark coverage threshold 80
```

## High-value inventory kinds

Completion gate kinds are defined once in `engine/scripts/lib/high-value-kinds.mjs` (re-exported by coverage and onboard status). Each item must end up **cited on a kb/ page** or listed under **Not covered yet** on the repo's depth page (`kb/system/<id>.md`).

`config-key`, `env-var`, `env-placeholder`, `env-reference`: cover with **grouped tables** per service when useful; they count toward informational inventory % only, not the 80% gate.

## Build the page plan (before writing depth pages)

1. List each repo id and count inventory items by kind (from JSON or `aik coverage` output).
2. For each repo with a clone, schedule one `kb/system/<id>.md` from `templates/service-depth.md` (`layer: depth`).
3. Map skim pages (orientation, map, glossary, start-here) to the inventory items they will cite.
4. Cross-check `kb/index.md` and `roles/`: remove or fill any `status: placeholder` page still linked; record unfilled topics on `kb/open-questions.md` with what source would close them.

## Depth page sections (fixed order)

Use `templates/service-depth.md`. For Spring services you may run `node scripts/learn.mjs facts <repo>` first; for other stacks, rows come from inventory items and README only — never from memory. Invoke `/aik-learn` when facts exist; otherwise inventory-only tables are enough.

Sections with no evidence: one line **No evidence found in registered sources** and an open question — never omit the section heading.

Allow **several** Mermaid blocks on depth pages (`layer: depth`); each diagram still ≤12 nodes. Add a **sequenceDiagram** per main flow when endpoints/messaging in the inventory support it.

## Stage-end report (required every stop)

Print:

- **Wrote:** list of `kb/` and `roles/` paths created or changed this stage.
- **Coverage:** baseline vs now (doc line %, inventory item %, and high-value kind cited/total); if coverage script missing, say so.
- **Remains:** repos without depth pages, high-value uncited items, placeholders still in the index, open role-path gaps.
- **Not complete:** one line `Onboarding is NOT complete. Next: <exact action — stage number, chunk, coverage re-run, or finish criteria>.`

When `pace` is `continuous`, do not wait for "continue" between stages unless blocked on the person (ingest yes/no, missing clone, or `aik update`).