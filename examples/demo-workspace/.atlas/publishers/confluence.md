# Publisher: Confluence

**Status: PLANNED. Not implemented.** No script exists; `publish: - target: confluence` in the config does nothing in this engine version.

Intended behaviour, following the [publisher contract](README.md): map `kb/` pages to a Confluence page tree under a configured parent page (folders become parent pages, `kb/index.md` becomes the space home), convert Markdown to Confluence storage format, push Mermaid as rendered images or a Mermaid macro if the instance has one, and stamp each page "Generated from <repo> at <commit> - edit the repository, not this page". Re-publishing replaces page bodies; pages are matched by a page id stored in a `publish-state` file (committed), so renames do not duplicate.

Open design questions for whoever builds it: which authentication to use and where the token lives; whether to delete Confluence pages for retired `kb/` pages; how to handle Confluence's page size limits.
