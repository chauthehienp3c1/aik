# Changelog

Engine releases, following [semver](https://semver.org). A workspace pins the release it was initialised or upgraded from (`engine_version` in `atlas.config.yaml`).
While the engine is 0.x, minor releases may change behaviour; each entry says what a workspace maintainer needs to do.

## 0.2.0 - 2026-11-15

Grounding: a claim without a checkable source can no longer get into the knowledge base unnoticed, and a reader can see how far each page has been checked. This does not (and cannot) guarantee that a model never states something untrue; [docs/grounding.md](docs/grounding.md) says what each layer checks and what still gets through.

- **Citations on every statement.** Footnote citations to code (file and lines at a commit), to documents and PRs (lines or number, plus a verbatim quote) and to transcripts (timestamp, plus a quote). Templates, `AGENTS.md` and the skills use them.
- **`lint-kb` enforces them:** uncited units, citations that do not resolve, quotes not word for word in the source, a normalized source edited after ingest, code citations at the wrong commit, diagram boxes and arrows that no cited statement names, inferred statements (strict mode), a "verified" page resting on a document. In CI, code citations are reported as unchecked, not passed; `--require-checked` enforces them where clones are registered.
- **New skill `atlas-verify`** with `verify-packet.mjs` and `verify-stamp.mjs`: a separate agent judges each statement and diagram element against the cited text; unsupported ones are removed or become questions; the pass is recorded with a hash of the page. `atlas-onboard`, `atlas-ask` and `atlas-refresh` run it before proposing anything.
- **Strict inference mode, on by default** (`grounding.inference: forbid`): inferences become open-questions entries. `label` keeps labelled inferences.
- **Grounding rules for chat answers** and **no sources, no content** (`atlas-onboard` writes no page without a registered source; `doctor --require-sources`).
- **Review status is visible:** a generated banner under each page title and a line in the index say whether a second agent and a person have checked the page; the page text hash makes any later edit show as "changed since". Agents never set human review (`scripts/review.mjs` needs an interactive terminal).
- New scripts: `sync-status`, `cite`, `verify-packet`, `verify-stamp`, `review`. `ingest` records `normalized_hash`. Role guides keep counts, rankings and judgements out of `kb/` pages.
- Schema version 2 with migration `0001-from-1-to-2.mjs`; the demo workspace is rewritten to comply.

Upgrading from 0.1.x: run `atlas upgrade`, then expect `lint-kb` to fail on every filled-in page until it is re-cited (see [docs/upgrading.md](docs/upgrading.md)). Nothing in `kb/` is rewritten for you. `git checkout v0.2.0` in your engine clone first.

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
