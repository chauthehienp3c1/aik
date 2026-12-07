# Publisher: site (Docusaurus)

`aik publish site` turns the published pages (`kb/`, plus `work/`, `findings/` or `roles/` when `include:` lists them) into a [Docusaurus](https://docusaurus.io) site. It **builds on the person's own machine to be looked at, and stops**. `aik publish site --deploy` pushes the build to GitHub Pages only after the person confirms.

The engine itself is Node-standard-library only and never runs npm, except in this explicit build step, where it runs the person's own `npm` (Node.js 20 or newer) in the working folder. **npm runs the template's code during the build**, so only use a template you trust. `aik doctor` warns when Node or npm is missing and a site is configured.

## What it does

1. Checks `lint-kb` is clean (secrets included) and picks the pages (`include` / `exclude` as for the other targets; placeholders never publish; `kb/open-questions.md` and `kb/doc-vs-code.md` publish by default unless `exclude:` lists them). Relative links are rewritten for the site; links to unpublished pages become plain text. A link check refuses publish when a generated page still contains an internal link to a page that is not published.
2. Chooses the template (below), fetches it, and checks that it can build (package.json, a build script, `@docusaurus/core`, a Docusaurus config with docs enabled).
3. Assembles a working folder (`.aik/site/`, git-ignored; `--out` for another, even outside the workspace): a **staging copy** of the template (the template folder and git are never modified) with what aik writes into it; when the template is not already wired for aik, aik wraps the config in that copy only.
4. Scans the staged config for `process.env.*` references, resolves each from the shell environment, `publish.site.env` in `aik.config.yaml`, or inference (for example `GITHUB_ORGANISATION` / `GITHUB_REPO` from `origin` or `gh`), prints one line per variable (`name=value (source)`), and passes them only to `npm run build` (never written into the template). If anything is still missing or only a low-confidence guess exists, it stops before npm with exit **12** and, with `--json`, prints the list for an agent to ask once; answers belong under `env:` on the `site` publish entry.
5. `npm install` (only when the template's `package.json` changed or `node_modules` is missing), then `npm run build`.
6. Prints the page count, anything left out, links to unpublished pages (shown as plain text), Docusaurus's own warnings, and how to look at it. A failed build is reported as **not published**.

**Looking at it.** The build is for `http://localhost:3000` (site root), so it is shown with Docusaurus's own `serve`, not by opening a file: `cd .aik/site && npm run serve`, or `aik publish site --serve` (stays in the foreground until Ctrl-C). The plain command returns as soon as the build is done, so an agent can run it and relay where to look.

**Deploying** (`--deploy`): needs a real terminal and refuses without one. It prints that on most GitHub plans a Pages site is public even when the repository is private, that Pages for a private repository needs GitHub Pro, Team or Enterprise at all, and that only Enterprise Cloud can make it private; then the person types `owner/name` of the workspace's own `origin`. Then it builds again with the address GitHub Pages will use (`https://<owner>.github.io/<repo>/`, or the site root for `<owner>.github.io`), commits the build as the content of the `gh-pages` branch in a temporary folder and pushes it (a normal push, never forced) with the person's existing git authentication; nothing is stored or written. It refuses when `gh-pages` already holds files aik did not publish (no `.aik-site` marker), when `origin` carries a credential, or is not a github.com repository. **It never changes a repository setting**: it ends by telling the person the one setting to switch on (Settings > Pages > Source: Deploy from a branch > `gh-pages`, folder `/`).

## Choosing a template

| `template:` under the `site` entry of `publish:` in `aik.config.yaml` | Meaning |
|---|---|
| `default` | the template bundled with the engine: `.aik/publishers/docusaurus/default/` in the workspace |
| `{ repo: owner/name, commit: <sha> }` | a GitHub repository (or any git address), cloned with the person's own git into the aik home (`<AIK_HOME>/templates/`) and pinned to the commit recorded here |
| `{ path: ../my-template }` | a folder, relative to the workspace or absolute |

The first time a person publishes with none set, aik asks once at a terminal (Enter = the bundled default); `--template default|owner/name|<folder>` sets it without a terminal. Without a terminal and without a choice the bundled default is used and nothing is recorded. A repository is pinned at its current head the first time; choose it again with `--template` to move the pin.

## What aik writes

A template is a Docusaurus 3 project. aik writes **only** these into the **staging copy** on every publish (it detects the docs folder from `docs.path` in the config when it is not `docs/`):

| Path | What |
|---|---|
| `<docs.path>/` (default `docs/`) | the pages as plain `.md` (not MDX): front matter `id`, `title`, `description`, and `slug: /` for the home page; a one-line review status under the title with the full account in a collapsed `<details>`; footnotes as a **Sources** section (one row per referenced source, quote collapsed; every citation field is HTML-escaped; the few inline HTML tags are `details`, `summary`, `a`, `strong`, `code`, `wbr`); Mermaid blocks; a note at the end that the page is a generated copy |
| `sidebars.generated.json` | the sidebar. With a [site plan](#the-site-plan-optional): landing home, **Start here**, the plan's groups, **All pages**, and **Open questions** when published and not placed by the plan. Without one (automatic grouping): landing home, **All pages**, newcomer-ordered KB sections (start → system → flows → current work → reference; section overviews are category links only, not duplicated; single-page folders flatten), then any other published folder (`work/`, `findings/`, `roles/`) as its own category. The landing page has an "Ask in Cursor" block and no role-based navigation. Section labels are software-oriented when `knowledge.profile` is `software` and neutral ("How it is organised", "How work flows", "Reference") when it is `general`; `knowledge.field` appears in the landing intro |
| `aik-site.json` | `title`, `tagline`, `url`, `baseUrl`, `organizationName`, `projectName`, `footer`, `navbar`, `generated`, `commit`, `workspace`, `team` |

## The onboarding structure (services)

When the knowledge base has pages under `kb/services/<service>/`, the automatic sidebar (no site plan) starts with the standard onboarding menu, before the newcomer sections:

- **Overview**: the home page.
- **Across services**: `kb/e2e.md` with the cases in `kb/e2e/` (one page per end-to-end case), `kb/event-contract.md`, `kb/databases.md`; each only when published.
- **Services**: one category per domain (front matter `domain` of the service overview; with one domain there is no domain level), each service a collapsed category. Its link is `overview.md` (or `index.md`); its items are `e2e.md` (End-to-end cases), `databases.md` (Databases), `apis.md` (APIs), its other pages by name, then a **Flow Explorer** link to `/flow-explorer?service=<service>`. The label is the overview's `service_name` or `title`.

The sidebar carries what the Flow Explorer page needs: a service category has `customProps: { service, domain }`, and an end-to-end case whose front matter lists `services:` has `customProps: { services }`. Pages placed here are not repeated in the newcomer sections. With more than one domain, each domain is a category labelled with its number of services. Docusaurus opens the category that holds the current page by itself.

Next and previous follow the menu: Overview, End-to-end cases, the contract, Databases, then the first service. Inside a service they stay in it: aik writes `pagination_prev: null` on its first page and `pagination_next: null` on its last page, so the last thing in that service's menu is its Flow Explorer link.

The home page of such a site (when `kb/index.md` is not published and there is no site plan) starts with **What happens, in one picture** (the `summary` of `kb/e2e.md`, never invented), then **Services** grouped by domain with each overview's `summary`, then a staged **Start here** path: get oriented, follow a case, the contract, the data, one service in depth, then the Flow Explorer. Reading times are shown only from front matter `read_minutes`. Topics, keys and endpoints belong on the contract page, not here.

The default template's top menu has only **Docs** (the sidebar) and **Flow Explorer** (`src/pages/flow-explorer.js`, the end-to-end cases of all services, or of one with `?service=`). The scope is a row of plain links, or one dropdown grouped by domain above five services, and a scoped view says how many cases it leaves out and links the full flow. Copy buttons on code blocks are always visible and a polite live region says "Copied". On a page under `/services/<service>/` the Flow Explorer link goes to that service's scoped explorer (`src/client/aik-flow-scope.js`). The right column is Docusaurus's own "On this page". `navbar` in `aik-site.json` is still written for templates that want aik's page links; the default template does not use it.

## The site plan (optional)

`publish/site-plan.json` lets the model design the menu and the landing intro of the site at publish time, from the material (`/aik-publish` asks who will read the site, or infers it and says so in one line, then writes the plan). aik never writes it. Schema: `engine/schema/site-plan.schema.json` (`.aik/schema/` in a workspace); it is not one of the files versioned by `schema_version`.

```json
{
  "version": 1,
  "audience": "one line: who reads the site",
  "intro": "one or two plain sentences for the landing page",
  "start_here": ["kb/orientation.md"],
  "groups": [{ "label": "Plain label, 40 characters at most", "pages": ["kb/system/map.md"] }]
}
```

- **Checked on every publish.** Every path must exist and be published (not excluded, not a placeholder), no page may be listed twice (in `start_here` or any group), `kb/index.md` and the generated All pages catalogue cannot be listed, labels are plain text, at most 40 characters and distinct (not "Start here" or "All pages"), `audience` and `intro` are plain text (no links, addresses, HTML, backticks or line breaks). A plan that fails does not publish: the command prints every problem and builds nothing. Delete the file to go back to the automatic menu.
- **What it changes.** The sidebar (above), the landing intro, a "Written for" line and the Start here list, and the navbar's Start here link (its first `start_here` page). Pages it does not list are not in the menu but stay published and in **All pages**. Everything else on the landing page (Ask in Cursor, status, sources) is unchanged.
- **No plan:** the automatic grouping is used exactly as before. The handover bundle carries the plan as `site_plan` in `handover.json` (null without one).

`aik publish site` prints `Site menu: …` (the plan or the automatic grouping) and the sidebar tree. It does not print hints about empty fixed sections.

## What a template must have

- `package.json` with a `build` script that builds into `build/` and a dependency on `@docusaurus/core`;
- a `docusaurus.config.(js|cjs|mjs|ts)` that enables documentation (`@docusaurus/preset-classic` with docs, or `@docusaurus/plugin-content-docs`);
- stay under 20 MB (without `node_modules` and `build`) and contain no symbolic links.

If anything here is missing, `aik publish site` stops with a short list of what to add and why — not a generic "contract" error.

## Optional integration (recommended)

Your own template does **not** need to read `aik-site.json` or `sidebars.generated.json` up front. In the staging folder, aik can wrap a stock Docusaurus config so that:

- `markdown.format` is `'md'` (knowledge-base pages use `{`, `<` and footnotes; MDX would break the build);
- docs are served at the site root (`routeBasePath: '/'`) so the home page can use `slug: /`;
- the sidebar comes from `sidebars.generated.json`;
- `title`, `url`, `baseUrl` and the footer come from `aik-site.json` when the template leaves them unset.

The wrapper touches only keys Docusaurus 3.x validates at the top level (for example `url`, `baseUrl`, `presets`, `markdown`, `themeConfig`). Anything else from your template config is preserved under `customFields` (including legacy top-level `docs`). aik metadata (`workspace`, `team`, `commit`, `generated`) is under `customFields.aik`. Invalid nested keys such as `markdown.hooks` are not copied; `onBrokenMarkdownLinks` is set at the top level instead.

The bundled default (`.aik/publishers/docusaurus/default/`) already does this without a wrapper. For a template you maintain, matching that wiring avoids the wrapper and is a good long-term choice.

**Bring your own publisher:** set `publish.site.command` in `aik.config.yaml` to skip Docusaurus entirely. aik stages the Markdown pages and sidebar, then runs your command with `AIK_SITE_DOCS_DIR`, `AIK_SITE_SIDEBAR`, `AIK_SITE_OUT`, and `AIK_SITE_SETTINGS`. See `docs/publishing.md`.

Everything else (theme, CSS, favicon, logo, extra pages in `src/`) is the template's. The bundled default enables `@docusaurus/theme-mermaid` and **offline search** via `@easyops-cn/docusaurus-search-local` (pinned in the template `package.json`). aik adds the same plugin in the staging copy when a custom template does not already configure local search.

On the `site` publish entry, `clickable_citations: false` keeps footnote locators as plain text (default is true).

## Files here

`docusaurus/default/` is the bundled default template. The owner keeps a master copy as a private GitHub template repository, `aik-docusaurus-template`; the engine's copy is the one that ships.
