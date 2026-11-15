# Adapter: confluence

**Status: NOT IMPLEMENTED in this engine version.** There is no script and `scripts/ingest.mjs confluence ...` exits with an error saying so.

## Interim route

1. Export the pages from Confluence **as PDF** (HTML and XML are not read): for a space, *Space settings -> Content tools -> Export space -> PDF*; for a single page, *... -> Export -> PDF*. Or copy the page text into a `.md` file.
2. Save the files in `sources/exports/`. That folder is git-ignored on purpose: exports often contain credentials, customer data or HR content, and only the manifest is committed.
3. Run `node scripts/ingest.mjs folder` (it picks Markdown or PDF by file type), or ingest a file yourself (`node scripts/ingest.mjs pdf ...`). Add `--note "exported from Confluence space <KEY>, page '<title>', <date>"` so it can be re-exported later, and `--ai-generated` if the page is machine-written or you cannot tell.
4. Read the normalized file for secrets and personal data before committing.

Confluence content usually sits at trust tier 5 or 6 (human-written or AI-generated docs): treat it as claims to check against code. The `atlas-ingest` skill's spot-check step applies as usual.

## What a real adapter would do (not built)

Fetch pages by space/page id through the Confluence API with a token held outside the workspace, convert storage format to Markdown, record page id and version in the manifest, and use the page's "last modified" date for `modified`. Until then, re-export manually when the source changes, save it under the same name, and run `node scripts/sync-sources.mjs`.

## Optional: fetch it for you

Export-then-ingest stays the default. A team can choose a provider that provides `docs.fetch` (and `docs.search`), or set up a built-in one after confirming it: see [Connecting sources automatically](README.md#connecting-sources-automatically-optional). A provider saves the page into `sources/exports/`; the route above (`atlas ingest folder`) does the rest.
