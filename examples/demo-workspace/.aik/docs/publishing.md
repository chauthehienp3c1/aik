# Publish the knowledge base

> **A GitHub Pages site is public on most GitHub plans, even when the repository is private.** Decide who may read it before you turn Pages on.

Publishing makes a one-way copy of the pages. The workspace in git stays the only place anyone edits; a copy is never read back, and the next publish replaces it.

In Cursor, `/aik-publish` chooses between a **handover bundle** (when a `publish-site` adapter is set) and the bundled Docusaurus flow below. It never deploys; that stays a step you take at your own terminal.

## Markdown files

1. **Publish:**

   ```bash
   aik publish markdown
   ```
2. Open `_markdown/`: the pages, each with its one-line review status under the title, and a README saying it is a copy. By default each page ends with an aik attribution line and a hidden `<!-- aik:stamp v… -->` comment. Turn that off with `stamp.enabled: false` in `aik.config.yaml` or `aik publish markdown --no-stamp`.

When `signing.key` (or the `AIK_SIGNING_KEY` environment variable) points at an SSH private key, the output folder also gets `aik-provenance.json` (every file and its SHA-256) and `aik-provenance.json.sig`. Without a key, publish prints a warning and still succeeds. Check a copy later with `aik verify _markdown/`; sign again with `aik sign _markdown/`.

## A website (Docusaurus, GitHub Pages)

You build it on your own machine first and look at it; nothing goes online until you confirm. It needs Node.js 20+ and npm (`aik doctor` checks).

1. **Build and look:**

   ```bash
   aik publish site
   cd .aik/site && npm run serve
   ```

   The first run asks which template to use (Enter = the one that comes with aik; or a GitHub repository `owner/name`, or a folder), records the answer in `aik.config.yaml`, installs the site's dependencies (about a minute, once) and builds. Then open <http://localhost:3000>. `aik publish site --serve` builds and serves in one go until you press Ctrl-C.
2. **Decide who may see it.** On most GitHub plans a Pages site is public even when the repository is private. Pages for a private repository needs GitHub Pro, Team or Enterprise at all, and only Enterprise Cloud can make a Pages site private.
3. **Publish**, at a terminal:

   ```bash
   aik publish site --deploy
   ```

   It repeats that warning, asks you to type the repository name (`owner/name`), builds again with the address GitHub Pages will use, and pushes the result to the `gh-pages` branch of this workspace's own remote with your existing git login. It refuses to run without a terminal, refuses to overwrite a `gh-pages` branch that holds anything aik did not publish, and **never changes a repository setting**.
4. **Switch Pages on yourself:** on GitHub, Settings > Pages > Source: Deploy from a branch > `gh-pages`, folder `/` > Save. The site is then at `https://<owner>.github.io/<repository>/`.

The site is built in `.aik/site/` (git-ignored; `--out` picks another folder). Each page has one short status line under its title (`Draft · agent-checked 19 Nov 2026 · source 01117ba`) with the full review account collapsed under it; the footnotes become a **Sources** section at the end of the page with one row per source (source, then `path:lines` as a link when the remote is known, the quoted text collapsed), each marker in the text links to its row, and hovering or focusing a marker previews the row (a small script in the default template, no dependencies; a custom template that does not include it still has working links). Diagrams are kept; a link to a page that is not published shows as plain text, and the command says how many.

The bundled default template adds **offline full-text search** (no API key) and replaces the long generated `kb/index.md` catalogue with a **landing page** (start here, an Ask in Cursor block, status, sources) plus a separate **All pages** table. Footnote **code citations** link to the file and line range on GitHub, GitLab or Bitbucket when the source manifest entry has a recognised remote, or when the manifest records a **local clone path** and the clone's `origin` is a recognised remote (from `.aik/local.yaml`, no network). Opt out with `clickable_citations: false`. For self-hosted GitLab, add hostnames under `gitlab_hosts:` on the `site` publish entry.

### The menu and landing

By default the site groups pages automatically. To have the menu and landing intro designed for the people who will read it, run `/aik-publish` in Cursor: it asks who will read the site and what they need first (or infers it and says so in one line), reads the page summaries and writes `publish/site-plan.json` from the material. Commit that file with the workspace; it never carries anything but page paths, plain labels and two short sentences. `aik publish site` checks it every time and refuses to publish, listing every problem, when a page it names does not exist or is not published, a page is listed twice, or a label or sentence is not plain text. Delete the file to return to the automatic menu. Pages the plan does not list stay on the site and in **All pages**. Details: `engine/publishers/docusaurus.md`.

### Your own look

A team can use its own Docusaurus template instead of the bundled one. **A template is code that npm runs while the site builds: only use one you trust.**

1. Point at any Docusaurus 3 project with `package.json`, a `build` script, `@docusaurus/core`, and docs enabled (`@docusaurus/preset-classic` or the docs plugin). You do **not** have to wire `aik-site.json` or `sidebars.generated.json` yourself: aik adapts a stock template in the git-ignored staging folder (see `engine/publishers/docusaurus.md`). The bundled default is still the recommended model. An npm warning about `minimum-release-age` from the template's `.npmrc` is harmless and is not treated as a build failure.
2. Put it in a GitHub repository, or a folder.
3. Choose it once:

   ```bash
   aik publish site --template acme/our-site-template
   ```

   or `--template ../our-site-template` for a folder. A repository is cloned with your own git login into your aik home and pinned to a commit, recorded in `aik.config.yaml`:

   ```yaml
   publish:
     - target: site
       template: { repo: acme/our-site-template, commit: 3f2a9c1 }
   ```
4. If something required to build is missing (no docs plugin, no `build` script, and so on), aik stops with a specific list of what to add and why. To move to a newer version of a template repository, choose it again with `--template`.
5. **Template environment variables.** Some custom configs read `process.env` (for example `GITHUB_ORGANISATION` for `path.join`). aik discovers those names, tries your shell, `publish.site.env`, and sensible defaults from the workspace git remote or `gh`, then passes them only to `npm run build`. If it cannot set every name confidently, it exits with code **12** (`aik publish site --json` prints what is missing). Record answers in `aik.config.yaml`:

   ```yaml
   publish:
     - target: site
       env:
         GITHUB_ORGANISATION: your-org
         GITHUB_REPO: your-repo
   ```

   A failed build does not publish anything; fix the template or env and run again.
6. **Your own GitHub Pages / site publisher (recommended override).** If your team maintains a Cursor skill for Pages (or another static site pipeline), register it like other adapters:

   ```bash
   aik adapters set publish-site skill:github-pages
   ```

   Put the skill in `adapters/github-pages/` with `provides: [site.publish]` in `SKILL.md` frontmatter (see `engine/adapters/publish-site.md`). Commit the choice in `aik.config.yaml` `adapters:`.

   Then `aik publish site` (and `/aik-publish` for a website) **hand over completely**: aik does not pick a Docusaurus template or run npm. It exports **handover bundle v1** (`handover.json`, processed `pages/**`, legacy `sidebars.generated.json` and `aik-publish-index.json`) under `_site-handover/` by default — same page set and link resolution as the Docusaurus publisher, not the plain `aik publish markdown` bundle. An agent should read your skill and finish build, preview, and deploy using that export.

   `aik adapters discover --repos <sibling-repos>` can suggest skills whose names look like GitHub Pages publishers. `aik adapters` and `aik status` list `publish-site` like other types.

7. **Docusaurus staging + custom shell command (shortcut).** If you still want aik to stage Docusaurus-shaped files and run one command (without the full bundled template flow), set `publish.site.command` on the `site` entry. aik stages `docs/`, `sidebars.generated.json`, and `aik-site.json`, then runs your command with:

   | Variable | Meaning |
   |---|---|
   | `AIK_SITE_DOCS_DIR` | folder of staged `.md` pages |
   | `AIK_SITE_SIDEBAR` | path to `sidebars.generated.json` |
   | `AIK_SITE_OUT` | folder your command should write the built site into (`build/` by default) |
   | `AIK_SITE_SETTINGS` | path to `aik-site.json` |

   ```yaml
   publish:
     - target: site
       command: npm run build-site
   ```

   This path is ignored when `publish-site` adapter is set. Your command must leave `index.html` under `AIK_SITE_OUT`.

## Confluence

Pages are created in a space you name. Nothing is sent until you add `--apply`.

1. In `aik.config.yaml`:

   ```yaml
   publish:
     - target: confluence
       base_url: https://yourteam.atlassian.net/wiki
       space: PAY
   ```
2. `aik publish confluence` shows the plan (what it would create or update) and sends nothing.
3. Create an API token (Atlassian account > Security > API tokens), then in your shell:

   ```bash
   export CONFLUENCE_EMAIL=you@yourteam.example
   export CONFLUENCE_API_TOKEN=...
   ```
4. `aik publish confluence --apply`

Good to know:

- **Not yet run against a real Confluence.** It targets the Confluence Cloud REST API (`/rest/api/content`, version 1) and has only been tested against a stand-in server. Confluence Data Center and Server (personal access tokens) are not supported. Try it on a test space first.
- The token is read from the environment and is never written to any file or printed.
- It creates and updates only pages it created itself; their ids are in `publish/confluence-state.json` (commit it). A page that already has the same title is reported, never taken over: set `title_prefix` in the settings.
- Each page starts with a note saying it is generated from the workspace and must not be edited there. If someone edits a page in Confluence anyway, the next publish skips it and says so; `--overwrite` replaces the edit.
- A page that leaves the publish set is left in Confluence and reported, never deleted.
- Confluence has no built-in Mermaid, so a diagram is written as a code block holding its source, under a one-line caption.
- Optional settings: `parent` (a page id to put the knowledge base under) and `title_prefix`.

## What goes out

Only `kb/`, and never a page that is still a placeholder. `kb/open-questions.md` and `kb/doc-vs-code.md` are published by default. To leave them off the site, list them under `exclude:` (links then show as plain text with a note):

```yaml
publish:
  - target: site
    include: [kb/**]
    exclude: [kb/open-questions.md, kb/doc-vs-code.md]
```

On the site, links to pages that did not publish (placeholders, excluded paths) are rewritten to plain text with a short note. Pages may link `../kb/foo.md` or bare kb paths such as `orientation` or `system/map`; both resolve to the published kb page. After conversion, publish refuses to build when a generated page still contains an internal link to a page that is not published.

`work/` and `findings/` can be added to `include`. `sources/` and `.aik/` never can be.

## Safety checks

- It refuses to run unless `aik lint` is clean, which includes the secrets check, and it scans what it is about to send again.
- Output goes into a folder that is not part of the workspace itself (`--out` to choose), and an existing folder is only reused if an earlier publish made it.
- Raw HTML and HTML comments in a page are dropped or shown as plain text, and links such as `javascript:` never become links.
- A link to a page that is not published shows as plain text, and the command says how many.

## Sending it automatically

Not built. Publishing is a deliberate step by a person.
