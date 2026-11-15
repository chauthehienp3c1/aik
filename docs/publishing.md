# Publish the knowledge base

> **A GitHub Pages site is public on most GitHub plans, even when the repository is private.** Decide who may read it before you turn Pages on.

Publishing makes a one-way copy of the pages. The workspace in git stays the only place anyone edits; a copy is never read back, and the next publish replaces it.

## Markdown files

1. **Publish:**

   ```bash
   atlas publish markdown
   ```
2. Open `_markdown/`: the pages, each with its review banner, and a README saying it is a copy.

## A website (GitHub Pages or any web host)

1. **Build the site:**

   ```bash
   atlas publish pages
   ```
2. **Look at it:** open `_site/index.html` in a browser.
3. **Decide who may see it** (see the warning above). The command builds the site and stops: it never pushes, never switches on GitHub Pages and never changes a repository setting.
4. **Put it online.** Upload `_site/` to any web host, or have a person with admin rights:
   - copy `.atlas/publishers/pages-workflow.yml` to `.github/workflows/`
   - switch on Pages (Settings > Pages > Source: GitHub Actions)
   - run the workflow by hand

Add `_site/` and `_markdown/` to `.gitignore` unless you mean to commit them.

### Your own look

A team that has its own site template keeps it in its workspace, and `atlas upgrade` never touches it.

1. `atlas publish template acme` copies the default into `publish/acme/`. Or put your own files there.
2. Edit them.
3. In `atlas.config.yaml`, under `publish:` add

   ```yaml
   publish:
     - target: pages
       template: acme
   ```
4. `atlas publish pages`, then commit `publish/acme/`.

A template is a folder of data, never code to run:

- `template.html`: the page, with placeholders `{{content}}` (required), `{{page_title}}`, `{{site_title}}`, `{{nav}}`, `{{meta}}`, `{{footer}}`, `{{root}}` (path back to the site's top), `{{mermaid}}` and `{{generated}}`. Nothing else is allowed, and a typo is an error that names it. Text values are escaped for you.
- `style.css`: copied to `assets/style.css`.
- `settings.yaml` (optional): `title`, `footer`, and `mermaid_script` (an `https://` address of a script that draws diagrams; off by default, so diagrams show as their source text).
- `assets/` (optional): images, fonts and `.css` only. Scripts and SVG are not copied.

The site keeps each page's review banner, evidence label and check date, footnotes with their back links, and diagrams.

## Confluence

Pages are created in a space you name. Nothing is sent until you add `--apply`.

1. In `atlas.config.yaml`:

   ```yaml
   publish:
     - target: confluence
       base_url: https://yourteam.atlassian.net/wiki
       space: PAY
   ```
2. `atlas publish confluence` shows the plan (what it would create or update) and sends nothing.
3. Create an API token (Atlassian account > Security > API tokens), then in your shell:

   ```bash
   export CONFLUENCE_EMAIL=you@yourteam.example
   export CONFLUENCE_API_TOKEN=...
   ```
4. `atlas publish confluence --apply`

Good to know:

- **Not yet run against a real Confluence.** It targets the Confluence Cloud REST API (`/rest/api/content`, version 1) and has only been tested against a stand-in server. Confluence Data Center and Server (personal access tokens) are not supported. Try it on a test space first.
- The token is read from the environment and is never written to any file or printed.
- It creates and updates only pages it created itself; their ids are in `publish/confluence-state.json` (commit it). A page that already has the same title is reported, never taken over: set `title_prefix` in the settings.
- Each page starts with a note saying it is generated from the workspace and must not be edited there. If someone edits a page in Confluence anyway, the next publish skips it and says so; `--overwrite` replaces the edit.
- A page that leaves the publish set is left in Confluence and reported, never deleted.
- Confluence has no built-in Mermaid, so a diagram is written as a code block holding its source, under a one-line caption.
- Optional settings: `parent` (a page id to put the knowledge base under) and `title_prefix`.

## What goes out

Only `kb/` and `roles/`, and never a page that is still a placeholder. `kb/open-questions.md` (it names colleagues) and `kb/doc-vs-code.md` (disagreements nobody has decided) stay out by default. To change that, list patterns in the target's settings:

```yaml
publish:
  - target: pages
    include: [kb/**, roles/**]
    exclude: [kb/open-questions.md]
```

`work/` and `findings/` can be added to `include`. `sources/` and `.atlas/` never can be.

## Safety checks

- It refuses to run unless `atlas lint` is clean, which includes the secrets check, and it scans what it is about to send again.
- Output goes into a folder inside the workspace that is not part of the workspace itself (`--out` to choose), and an existing folder is only emptied if an earlier publish made it.
- Raw HTML, HTML comments and links such as `javascript:` in a page are dropped or shown as plain text.
- A link to a page that is not published shows as plain text, and the command says how many.

## Sending it automatically

Not built. Publishing is a deliberate step by a person.
