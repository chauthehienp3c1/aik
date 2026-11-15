# What `lint-kb` verifies, and what it does not

`node scripts/lint-kb.mjs [--strict] [--mermaid-cli] [--json]` in a workspace.

## It verifies (errors fail the run; warnings fail only with `--strict`)

| Check | Level |
|---|---|
| Every `kb/` page has frontmatter that parses (the YAML subset in `engine/schema/README.md`) and matches `frontmatter.schema.json` (types, enums, required fields; placeholders need only title, summary, roles, status) | error |
| `verified` evidence requires at least one `repo` source; a page citing a repo source needs `verified_at.commit` | error |
| Roles are listed in `atlas.config.yaml` (or are `all`); source ids exist in `sources/manifest.yaml` and have the matching type; `verified_at.date` is a real date | error |
| Internal Markdown links resolve to existing files inside the workspace (`kb/` and `roles/` pages, and the index) | error |
| `#anchor` fragments match a heading in the target file | warning |
| Mermaid blocks: closed; first line is a known diagram type; the type is allowed for the page kind (`flowchart` for overview, system map and components; `sequenceDiagram` for flows; `stateDiagram`/`stateDiagram-v2` for lifecycles; `erDiagram` for data; the page kind comes from `kind:` or the folder); brackets, `subgraph`/`end`, `alt`/`end` and `{}` balance | error |
| Diagram size: about 12 nodes is the aim (warning above 12), error above 15. Node counts are estimated from the diagram text, so they are approximate | warning / error |
| More than one diagram on a page; the older `graph` keyword | warning |
| Strings shaped like private keys, AWS/GitHub/Slack/Google tokens, `sk-` keys, or URLs with embedded credentials | error |
| `kb/index.md` exists and equals what `build-index` would generate now | error |
| Page has an `## Evidence` section; repo sources list `paths`; page under about 1500 words | warning |

## It does not verify

- **That a diagram renders.** The structural check cannot catch every syntax error Mermaid would reject. Only a real parse can: `--mermaid-cli` hands each diagram to the Mermaid CLI (`mmdc`, which drives a headless browser; install with `npm i -g @mermaid-js/mermaid-cli`). That mode was **not exercised** in building this version (the CLI was not installed); only its "not installed" error is tested. Without the flag, the linter says so at the end of every run.
- **That any claim is true,** that a "verified" page was really checked, or that an evidence label is honest. Those are for the reviewer of the pull request and for `/atlas-refresh`.
- **That nothing sensitive is in the text.** Secret detection recognises common token formats only, and does not look for personal data or customer data.
- **That linked external URLs work.**
- **Prose quality**, apart from the length and structure warnings.

## Why Mermaid is checked this way

Mermaid's own parser is JavaScript but needs a browser-like environment, and the official CLI pulls in a headless browser: too heavy to require of every new member. A structural check catches the failures the style rules care about (wrong type, oversized, unbalanced) for free everywhere, and the full parse is available where someone has the CLI.
