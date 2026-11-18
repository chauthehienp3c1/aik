# Publisher: confluence

`node scripts/publish.mjs confluence [--apply] [--overwrite]`. **Not yet run against a real Confluence**: it targets the Confluence Cloud REST API (`<base_url>/rest/api/content`, version 1) with an account email and API token, and was only tested against a stand-in server. Data Center and Server (personal access tokens) are not supported.

Settings in `publish:`: `base_url` (`https://<site>.atlassian.net/wiki`; https only), `space` (a space key), optional `parent` (page id), `title_prefix`, `include`, `exclude`.

- **Dry run by default.** It prints what it would create or update and sends nothing. `--apply` sends.
- **Credentials** are `CONFLUENCE_EMAIL` and `CONFLUENCE_API_TOKEN` from the environment. They are never written to config, state, logs or error messages (the token is scrubbed from anything it prints).
- **Only its own pages.** Created pages are recorded (id, title, content hash, version) in `publish/confluence-state.json`, which holds no secrets and is committed. Updates go only to those ids. A title that already exists in the space is reported, never taken over. A page that leaves the publish set is reported and left in place.
- **Edited in Confluence.** If a page's version moved on since the last publish, it is skipped and reported; `--overwrite` replaces the edit.
- **Marked as generated.** Every page starts with an info panel saying it is generated from the workspace and must not be edited there.
- **Structure.** `kb/index.md` becomes the parent page (named "<team> knowledge base"); other pages are its children. Links between pages become page links by title; links to unpublished pages become plain text.
- **Diagrams.** Confluence has no built-in Mermaid, so a diagram is a code block with the Mermaid source under a one-line caption.
- It stops at once on a 401 or 403 (credentials) or 429 (rate limit), and on a network failure; a problem with one page is recorded and the run continues. State is saved after every page.
