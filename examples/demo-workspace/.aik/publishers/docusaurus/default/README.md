# aik Docusaurus template (default)

This is the template `aik publish site` uses unless a team chooses its own. It is a normal Docusaurus 3 project; `npm install && npm start` shows the sample page.

## What aik writes into it

Before each build aik replaces exactly these, and nothing else:

| Path | What |
|---|---|
| `docs/` | the knowledge-base pages as plain `.md` (not MDX), with Docusaurus front matter |
| `sidebars.generated.json` | the sidebar: `kb/index.md` order, folders, and other published folders as categories |
| `aik-site.json` | `title`, `tagline`, `url`, `baseUrl`, `organizationName`, `projectName`, `footer`, `generated`, `commit`, `workspace`, `team` |

## What a template must keep

`docusaurus.config.js` reads `aik-site.json`, sets `markdown.format` to `'md'`, serves the docs at the site root, and `sidebars.js` reads `sidebars.generated.json`. `package.json` has a `build` script and depends on `@docusaurus/core`. Full contract: `.aik/publishers/docusaurus.md` in an aik workspace.

npm runs the template's code during the build: only use a template you trust.
