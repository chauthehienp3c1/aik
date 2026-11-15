# Publishers (outputs)

Run with `node scripts/publish.mjs <markdown|pages|confluence>`. The steps for a person are in `.atlas/docs/publishing.md`; this page is the contract the publishers keep.

## Contract

- **Markdown and Mermaid in git are the single source of truth.** `kb/` and `roles/` (plus `work/` and `findings/` only if a team lists them) are the only inputs. `sources/` and `.atlas/` are never published.
- A publisher makes a **one-way copy**. It never reads anything back and never edits `kb/`. If someone edits the copy, the next publish overwrites it, and the copy says so.
- Publishing is **explicit and per target**, run by a person. Nothing triggers it: not `check-stale`, not the weekly workflow.
- It **refuses to run unless `lint-kb` is clean** (secrets check included) and scans what it is about to send again.
- It skips pages with `status: placeholder`. By default `kb/open-questions.md` (names colleagues) and `kb/doc-vs-code.md` (undecided disagreements) are left out; a team opts in through `include` / `exclude`.
- Every page keeps its review-status banner, evidence label and `verified_at`.
- Output goes only into a folder inside the workspace that is not the workspace's own content. A folder is reused only if an earlier publish made it.
- Credentials for a target come from the environment and are never written to a file or printed.
- It builds and stops. It does not push, change repository settings or turn on a hosting feature.

## Targets

| Target | What it makes | Doc |
|---|---|---|
| `markdown` | a plain Markdown copy in `_markdown/` | [markdown.md](markdown.md) |
| `pages` | a static website in `_site/`, from a template | [pages.md](pages.md) |
| `confluence` | Confluence Cloud pages (plan first, `--apply` to send) | [confluence.md](confluence.md) |

## How Markdown becomes HTML

By a small renderer written for this (`scripts/lib/render.mjs`, no dependency). It understands only what a knowledge-base page uses and escapes everything it writes. Raw HTML in a page is shown as text, HTML comments are dropped, and only `http(s)`, `mailto`, anchors and relative paths survive as links.

## Files here

- `pages/default/`: the default site template (`template.html`, `style.css`, `settings.yaml`).
- `pages-workflow.yml`: an optional GitHub workflow that builds and deploys the site by hand-started run. Nothing uses it until a person copies it to `.github/workflows/`.
