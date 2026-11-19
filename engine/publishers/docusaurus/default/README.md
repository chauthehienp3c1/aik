# aik Docusaurus template (default)

This is the template `aik publish site` uses unless a team chooses its own. It is a normal Docusaurus 3 project; `npm install && npm start` shows the sample page.

## What aik writes into it

Before each build aik replaces exactly these, and nothing else:

| Path | What |
|---|---|
| `docs/` | the knowledge-base pages as plain `.md` (not MDX), with Docusaurus front matter |
| `sidebars.generated.json` | the sidebar: `kb/index.md` order, folders, and other published folders as categories |
| `aik-site.json` | `title`, `tagline`, `url`, `baseUrl`, `organizationName`, `projectName`, `footer`, `generated`, `commit`, `workspace`, `team` |

## How pages look

Each page has one short status line under its title (for example `Draft · agent-checked 19 Nov 2026 · source 01117ba`) with the full review account collapsed under it. Footnotes become a **Sources** section at the end of the page, one row per source (source, `path:lines` as a link when the repository's remote is known, the quoted text collapsed), and each marker in the text links to its row. `src/client/aik-sources.js` (registered as a client module in `docusaurus.config.js`) shows that row in a small popover when a marker is hovered or focused; it has no dependencies, and the marker is an ordinary link without it. The rules for the rows are in `src/css/custom.css`.

## What a template must keep

`docusaurus.config.js` reads `aik-site.json`, sets `markdown.format` to `'md'`, serves the docs at the site root, and `sidebars.js` reads `sidebars.generated.json`. `package.json` has a `build` script and depends on `@docusaurus/core`. Full contract: `.aik/publishers/docusaurus.md` in an aik workspace.

npm runs the template's code during the build: only use a template you trust.
