# Publishers (outputs)

**Status: none implemented in this engine version.** This folder documents the contract so that publishers can be added without changing how the knowledge base is built.

## Contract

- **Markdown and Mermaid in git are the single source of truth.** `kb/` (plus `roles/` and `kb/index.md`) is the only input to a publisher.
- A publisher pushes a **one-way copy** to an external target. It never reads anything back and never edits `kb/`. If someone edits the copy, those edits are overwritten on the next publish; the target page should say so.
- Publishing is **explicit and per target**: listed in `atlas.config.yaml` under `publish:` (for example `- target: confluence`), run by a person, never triggered by `check-stale` or the weekly workflow.
- A publisher must not publish `sources/` (raw exports, normalized files, manifest) or `.atlas/`, and must skip pages with `status: placeholder`. It should carry over each page's evidence label and `verified_at` so readers on the target can see how fresh it is.
- Credentials for the target live outside the workspace (environment variables or a secret store); a publisher never writes them to disk inside the workspace or to logs.
- Mermaid blocks are passed through as Mermaid where the target renders it; otherwise rendered to images by the publisher, not by hand.

## Planned targets

| Target | Status | Doc |
|---|---|---|
| Confluence | planned, not implemented | [confluence.md](confluence.md) |
| Docs site (static site generated from `kb/`) | planned, not implemented | [docs-site.md](docs-site.md) |

Don't treat these docs as working features: there is no code behind them yet.
