# Publisher: pages (static site)

`node scripts/publish.mjs pages [--template NAME] [--out DIR]` builds a static website into `_site/`. Plain HTML and CSS, no build step on the host, so any web host works. It also writes `.nojekyll`.

**It builds and stops.** It does not push, switch on GitHub Pages or change a repository setting. **On most GitHub plans a Pages site is public even when the repository is private**; the command says so every time. `pages-workflow.yml` in this folder is an optional workflow a person can adopt.

## Templates

`default` is the engine's (`pages/default/`). A team's own lives in `publish/<name>/` in its workspace (`atlas upgrade` never touches it); `node scripts/publish.mjs template <name>` starts one from the default. A template is a folder of data:

| File | What |
|---|---|
| `template.html` | The page. Placeholders: `{{content}}` (required), `{{page_title}}`, `{{site_title}}`, `{{nav}}`, `{{meta}}`, `{{footer}}`, `{{root}}`, `{{mermaid}}`, `{{generated}}`. Any other placeholder is an error. |
| `style.css` | Copied to `assets/style.css`. |
| `settings.yaml` | Optional: `title`, `footer`, `mermaid_script` (an `https://` address). |
| `assets/` | Optional: `.css .png .jpg .jpeg .gif .webp .ico .woff .woff2 .txt` only; no scripts, no SVG; 5 MB per file, 20 MB in total. |

Nothing in a template is run by the publisher. Placeholders are filled by plain substitution; text values are HTML-escaped, and `{{content}}`, `{{nav}}`, `{{meta}}`, `{{mermaid}}` and `{{generated}}` are built by the engine.

## Diagrams

A Mermaid block becomes `<pre class="mermaid">` holding the diagram source, readable as text. If `settings.yaml` sets `mermaid_script`, every page that has a diagram also loads that script and the browser draws it. Off by default so published pages load nothing from a third party.

## Output

Each page keeps its review banner, an evidence and check-date line, footnotes with back links, and a "generated, do not edit" note. A link to a page that was not published is plain text.
