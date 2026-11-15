# Adapter: onedrive (OneDrive / SharePoint)

**Status: NOT IMPLEMENTED in this engine version.** There is no script and `scripts/ingest.mjs onedrive ...` exits with an error saying so.

## Interim route

1. Download or sync the files you need (Word and PowerPoint: *Save as* PDF or export to Markdown with a converter you trust; Excel: export the relevant sheets as PDF, or paste them into a `.md` file as a table).
2. Save them in `sources/exports/` (git-ignored: these files frequently hold credentials, customer data or HR content).
3. Run `node scripts/ingest.mjs folder` (it picks the adapter by file type), or ingest a file yourself with `node scripts/ingest.mjs pdf ...` or `markdown ...`. Use `--note` to say where the file lived and when it was downloaded (SharePoint library, folder, date), and `--ai-generated` when machine-written or unsure.
4. Read the normalized file for secrets and personal data before committing.

## What a real adapter would do (not built)

Authenticate with Microsoft Graph using credentials kept outside the workspace, fetch by drive item id, convert Office formats, and record item id and version in the manifest. Until then, re-export manually when the source changes, save it under the same name, and run `node scripts/sync-sources.mjs`.

## Optional: fetch it for you

Export-then-ingest stays the default. A team can choose a provider that provides `files.fetch`, or set up a built-in one after confirming it: see [Connecting sources automatically](README.md#connecting-sources-automatically-optional). A provider saves the file into `sources/exports/`; the route above does the rest.
