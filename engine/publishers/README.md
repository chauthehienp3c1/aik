# Publishers (outputs)

Run with `node scripts/publish.mjs <markdown|site|confluence>`. The steps for a person are in `.aik/docs/publishing.md`; this page is the contract the publishers keep.

## Contract

- **Markdown and Mermaid in git are the single source of truth.** `kb/` and `roles/` (plus `work/` and `findings/` only if a team lists them) are the only inputs. `sources/` and `.aik/` are never published.
- A publisher makes a **one-way copy**. It never reads anything back and never edits `kb/`. If someone edits the copy, the next publish overwrites it, and the copy says so.
- Publishing is **explicit and per target**, run by a person. Nothing triggers it: not `check-stale`, not the weekly workflow.
- It **refuses to run unless `lint-kb` is clean** (secrets check included) and scans what it is about to send again.
- It skips pages with `status: placeholder`. `kb/open-questions.md` and `kb/doc-vs-code.md` publish by default; list them under `exclude:` on a target to leave them out (links then show as plain text on the site).
- Every page keeps its review-status banner, evidence label and `verified_at`.
- Output goes only into a folder that is not the workspace's own content. A folder is reused only if an earlier publish made it.
- Credentials for a target come from the environment (or the person's own git) and are never written to a file or printed.
- It builds and stops. The one exception is `site --deploy`: only at a terminal, only after the repository's name is typed, and it never changes a repository setting or turns on a hosting feature.

## Targets

| Target | What it makes | Doc |
|---|---|---|
| `markdown` | a plain Markdown copy in `_markdown/` | [markdown.md](markdown.md) |
| `site` | a Docusaurus site, built in `.aik/site/` to look at; `--deploy` pushes it to `gh-pages` after a confirmation | [docusaurus.md](docusaurus.md) |
| `confluence` | Confluence Cloud pages (plan first, `--apply` to send) | [confluence.md](confluence.md) |

## Files here

- `docusaurus/default/`: the default site template, a normal Docusaurus project.
