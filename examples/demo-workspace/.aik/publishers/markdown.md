# Publisher: markdown

`node scripts/publish.mjs markdown [--out DIR]` writes the selected pages to `_markdown/` (or `--out`, or `out:` in the settings) with the same folder layout, plus a README saying it is a read-only copy.

- Pages are copied as Markdown with their frontmatter and review banner. Raw HTML outside code is made inert (`<` becomes `&lt;`), HTML comments are removed, code is untouched.
- Links between pages stay relative, so a link to a page that was not selected is dangling in the copy.
- Settings (`publish:` in `aik.config.yaml`): `include`, `exclude`, `out`. Defaults: include `kb/**` (`roles/**`, `work/**` and `findings/**` publish only when listed); exclude `kb/open-questions.md` and `kb/doc-vs-code.md`.
