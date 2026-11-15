# Changelog

Engine releases, following [semver](https://semver.org). A workspace pins the release it was initialised or upgraded from (`engine_version` in `atlas.config.yaml`).
While the engine is 0.x, minor releases may change behaviour; each entry says what a workspace maintainer needs to do.

## 0.1.0 - 2026-11-15

First working draft.

- CLI: `atlas init`, `atlas upgrade [--check]`, `atlas doctor`.
- Skills: `atlas-onboard`, `atlas-ask`, `atlas-ingest`, `atlas-refresh`; always-on agent rules in `engine/AGENTS.md`.
- Scripts: `build-index`, `check-stale`, `lint-kb`, `ingest`, `doctor`. Dependency-free Node (18+).
- Adapters implemented: repo, markdown, pdf (needs `pdftotext`), transcript, github-pr (needs `gh`). Docs only (not implemented): confluence, onedrive, rally.
- Publishers: contract documented; none implemented.
- Templates: page, flow, component, decision. Schemas: config, manifest, frontmatter (schema version 1; no migrations yet).
- Workspace template with lint-on-PR and weekly freshness workflows; a fictional demo workspace.

Upgrading: nothing to do; this is the first release.
