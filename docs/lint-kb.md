# What `lint-kb` verifies, and what it does not

`node scripts/lint-kb.mjs [--strict] [--require-checked] [--mermaid-cli] [--json]` in a workspace. How this fits with the second-agent check and human review is in [grounding.md](grounding.md).

`lint-kb` also runs `lint-work` on `work/` and `findings/` (see [lifecycle.md](lifecycle.md)) and fails if that does.

## It verifies (errors fail the run; warnings fail only with `--strict`)

| Check | Level |
|---|---|
| Every `kb/` page has frontmatter that parses (the YAML subset in `engine/schema/README.md`) and matches `frontmatter.schema.json` (types, enums, required fields; placeholders need only title, summary, roles, status; `roles:` is a free audience tag or `all`) | error |
| `verified` evidence requires at least one `repo` source; a page citing a repo source needs `verified_at.commit` | error |
| Source ids exist in `sources/manifest.yaml` and have the matching type; `verified_at.date` is a real date | error |
| Internal Markdown links resolve to existing files inside the workspace (`kb/` pages, the index, and `roles/` pages an older workspace still has) | error |
| `#anchor` fragments match a heading in the target file | warning |
| Mermaid blocks: closed; first line is a known diagram type; the type is allowed for the page kind (`flowchart` for overview, system map and components; `sequenceDiagram` for flows; `stateDiagram`/`stateDiagram-v2` for lifecycles; `erDiagram` for data; the page kind comes from `kind:` or the folder); brackets, `subgraph`/`end`, `alt`/`end` and `{}` balance | error |
| Diagram size: about 12 nodes is the aim (warning above 12), error above 15. Node counts are estimated from the diagram text, so they are approximate | warning / error |
| More than one diagram on a page; the older `graph` keyword | warning |
| Strings shaped like private keys, AWS/GitHub/Slack/Google tokens, `sk-` keys, or URLs with embedded credentials | error |
| `kb/index.md` exists and equals what `build-index` would generate now | error |
| Writing: a table cell or list item whose whole plain text is "not found" (also "not found in repo"), "unknown", "none shown", "no data", "N/A", "TBD" or a lone dash, and a heading with nothing under it (`placeholder-content`). A value in code (`None`) or a lone "None" is not flagged. Not checked on `kb/open-questions.md` or on pages with front matter `kind: reference`, which record what is unknown. Existing workspaces see these errors until their pages are refreshed | error |
| Page has an `## Evidence` section; repo sources list `paths`; page under about 1500 words | warning |

### Grounding checks (0.2.0): every statement has a source you can open

These apply to every filled-in page (not placeholders). A "unit" is one paragraph, list item, table row, blockquote or code block in the body; headings, links-only lines, the one-line summary repeated under the title, the generated status banner, HTML comments, footnote definitions and the Mermaid blocks themselves are not units. On `kb/open-questions.md` (and under an "Open questions" heading, for lines containing a question mark) units need no citation, because a question is not a claim. A code block, including an annotated source tree, is cited by a footnote marker on the nearest non-blank line just before or just after the fence.

| Check | Code | Level |
|---|---|---|
| A unit with no footnote citation | `claim-uncited` | error |
| A footnote definition that is unreadable, referenced but undefined, or defined twice; a definition above `## Evidence`; one that is never referenced | `citation-malformed`, `footnote-undefined`, `footnote-duplicate`; `footnote-placement`, `footnote-unused` | error; warning |
| The cited source is not in the manifest, or is not listed in the page's `sources`; a cited file is not under the page's `paths`; a listed source is never cited | `citation-source-unknown`, `citation-source-unlisted`, `citation-path-unwatched`; `source-uncited` | error; warning |
| A document, PDF, PR or transcript citation: the line range or timestamp or PR number does not exist; the quote (at least 20 characters, at most 400) does not appear word for word, ignoring whitespace, in the cited place | `citation-range`, `citation-time-missing`, `citation-pr-missing`, `citation-quote-missing`, `citation-quote-short`, `citation-quote-long`, `citation-quote-required` | error |
| The normalized file was edited after ingest (its hash no longer matches the manifest's `normalized_hash`), so quotes against it cannot be trusted; or a source has no hash yet | `source-modified`; `source-unhashed` | error; warning |
| A code citation: the commit is not the page's `verified_at.commit` and not that source's manifest snapshot; with a clone registered, the commit or file does not exist there, or the lines are out of range | `citation-commit-mismatch`, `citation-commit-unknown`, `citation-file-missing`, `citation-range` | error |
| A code citation when **no clone is registered** (always the case in CI): it cannot be opened. It is counted and printed in the summary as UNCHECKED, never as passed; `--require-checked` turns each into an error | `citation-unchecked` | error only with `--require-checked` |
| In strict mode (`grounding.inference: forbid`, the default): `evidence: inferred`, or a unit labelled "Inferred" | `inference-forbidden` | error |
| Wording that usually marks a guess ("probably", "likely", "it looks like", "typically", ...) outside quotes and code | `hedge-wording` | warning |
| A page marked `verified` where a statement cites something other than code or git history/PRs | `evidence-verified-claim` | error |
| A statement that rests only on a transcript and is not phrased as what someone said ("X said ...") | `transcript-only` | warning |
| One citation under a unit longer than about 80 words; a code range wider than 80 lines or a text range wider than 40 | `claim-unit-long`, `citation-range-wide` | warning |
| Every box and arrow of a flowchart, sequence, state or ER diagram is named in a cited statement on the page (an arrow: both ends in one statement); a diagram line the reader cannot parse | `diagram-node-uncited`, `diagram-edge-uncited`; `diagram-unparsed` | error; warning |
| The review-status banner under the title is missing or does not match the page's records (run `node scripts/sync-status.mjs`) | `status-banner-missing`, `status-banner-stale` | error |
| A second-agent check or a human review recorded for earlier text of the page | `verification-outdated`, `review-outdated` | warning |

## It does not verify

- **That a quote supports the sentence it is attached to.** The linter proves the quote exists where the citation says; it cannot tell that a number was changed, an arrow reversed, a cause added or "can" turned into "does". The second-agent check (`/aik-verify`) exists for exactly this, and it is itself a language model. The diagram check likewise proves each box and arrow is *named* in a cited statement, not that the statement says they connect that way.
- **Headings, table header rows, diagram edge labels and short link text.** They are not units, so a claim placed there is not caught (link text over ten words is treated as a statement).
- **That a citation is the best one, or that nothing important is missing.** Absence is the hard case: a page can cite the top-level file listing for "there is no docs folder", and the script will confirm the listing, not the conclusion.
- **That code citations are real, in CI.** The code is not checked out there; they are reported as unchecked. Run with `--require-checked` on a machine with the clones registered.
- **That a source is itself right.** A faithfully quoted wrong document passes. The trust order and `kb/doc-vs-code.md` are the defence, and they rely on someone comparing.
- **That a hand-edited status banner or review record was not forged.** The records carry a hash of the page text, so an *edit* is noticed, but nothing authenticates who wrote a record. `review.mjs` refuses to run outside an interactive terminal; that is a speed bump against an agent doing it by accident, not authentication.
- **That a diagram renders.** The structural check cannot catch every syntax error Mermaid would reject. Only a real parse can: `--mermaid-cli` hands each diagram to the Mermaid CLI (`mmdc`, which drives a headless browser; install with `npm i -g @mermaid-js/mermaid-cli`). That mode was **not exercised** in building this version (the CLI was not installed); only its "not installed" error is tested. Without the flag, the linter says so at the end of every run.
- **That any claim is true.** The evidence label is derived mechanically from what the citations point at; whether a "verified" page was *checked* is shown by the banner (second agent, human), not by the label.
- **That nothing sensitive is in the text.** Secret detection recognises common token formats only, and does not look for personal data or customer data.
- **That linked external URLs work.**
- **Prose quality**, apart from the length and structure warnings.

## Why Mermaid is checked this way

Mermaid's own parser is JavaScript but needs a browser-like environment, and the official CLI pulls in a headless browser: too heavy to require of every new member. A structural check catches the failures the style rules care about (wrong type, oversized, unbalanced) for free everywhere, and the full parse is available where someone has the CLI.
