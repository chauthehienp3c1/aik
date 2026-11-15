# Adapter: markdown

**Status:** implemented. **How:** script, `scripts/adapters/markdown.mjs`. **Relies on:** nothing.

```bash
node scripts/ingest.mjs markdown sources/exports/checkout-design.md --id checkout-design [--ai-generated]
```

Reads one UTF-8 Markdown file (up to 5 MB), normalises line endings, and writes it to `sources/normalized/<id>.md`. The source's own frontmatter, if any, is kept as a visible code block so it cannot be mistaken for the normalized file's metadata.

- Trust tier defaults to `human-docs`. Use `--ai-generated` when the document is machine-written or you cannot tell: it becomes tier `ai-or-undated`, i.e. claims to check.
- `modified` is the file's modification date when the content changes; this is what `check-stale` compares against when deciding whether pages citing it are out of date.
- The manifest `location` is the file name only. Put raw files in `sources/exports/` (git-ignored) so the name means something, and note the original location with `--note`.

This is also the route for CSV and for exports from tools without an adapter: convert to Markdown (a table for CSV) and ingest it.
