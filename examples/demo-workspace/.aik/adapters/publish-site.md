# publish-site adapter

When `aik adapters set publish-site skill:<name>` (or mcp/cli), `aik publish site` exports a **handover bundle** and stops. No npm, no Docusaurus template, no `--serve`, no `--deploy`.

Default export directory: `_site-handover/` (override with `publish.site.handover_out` on the `site` publish entry).

Team skills declare `provides: [site.publish]`. Workspace skills live in `adapters/<name>/SKILL.md`. An explicit path is stored on the adapter entry (`path: /path/to/folder` or `~/path/to/SKILL.md`) — aik prints that path in the output; it is never copied into the bundle.

Example consumer: `engine/examples/docs/handover-team-skill/SKILL.md`.

## Bundle layout

| Path | Role |
|---|---|
| `handover.json` | Manifest (schema below) |
| `pages/**` | Processed Markdown (neutral frontmatter: `title`, optional `description`, `section` only) |
| `sidebars.generated.json` | Legacy Docusaurus-shaped sidebar (convenience) |
| `sidebars/docusaurus.json` | Same sidebar (duplicate for older consumers) |
| `aik-publish-index.json` | Legacy index + sidebar snapshot |
| `README.md` | Short human-oriented summary |
| `.aik-publish-handover` | Marker: safe to replace on the next export |

## `handover.json` schema version 1

`schema_version` is **1**. Additive fields may be added without bumping the version. Breaking changes would use `schema_version: 2`. **Legacy files** (`sidebars.generated.json`, `aik-publish-index.json`, `sidebars/docusaurus.json`) stay for **one release** after handover v1 ships so existing team skills can migrate.

| Field | Type | Meaning |
|---|---|---|
| `schema_version` | number | Always `1` for this format |
| `kind` | string | Always `aik-publish-handover` |
| `engine_version` | string | aik engine version that produced the bundle |
| `generated_at` | string | ISO date (workspace-local “today” when exported) |
| `workspace_name` | string | `workspace:` from `aik.config.yaml` |
| `team` | string | Team name from config |
| `commit` | string | Git commit at export time |
| `adapter` | object | `{ key, provider, label, origin, from }` for the resolved publish-site adapter |
| `pages` | array | One entry per published page: `rel`, `path` (under bundle), `title`, `section`, `kind`, `evidence`, `checked`, `human_reviewed` |
| `nav` | array | Navbar items (same shape as Docusaurus staging) |
| `sidebar` | array | Docusaurus sidebar tree |
| `landing` | object | `{ rel, path, markdown_path }` for the site landing (`kb/index.md`) |
| `all_pages` | object | `{ rel, path, markdown_path }` for the catalogue page |
| `citation_policy` | object | `{ clickable_citations, gitlab_hosts }` applied during conversion |
| `sources` | array | Summary of manifest sources (`id`, `type`, `commit`, `last_sync`) |
| `counts` | object | `{ published, left_out, open_questions, findings, unresolved_links }` |
| `left_out` | array | `{ rel, reason }` for pages not in the export |
| `team_skill` | string \| null | Absolute path to team `SKILL.md` when provider is `skill` |
| `bundle_dir` | string | Workspace-relative export folder |
| `manifest` | string | Always `handover.json` |

The **page set** and **link resolution** are produced by the same `gatherPages` + `convertPages` pipeline as the bundled Docusaurus site path (landing, all-pages, demoted links to unpublished pages, post-conversion internal link check).

## Compatibility promise

- **v1 additive changes** keep `schema_version: 1` (new optional keys only).
- **Legacy sidebar/index files** remain written alongside `handover.json` for one release; new consumers should read `handover.json` first.
- Team publishers own template, build, preview, and deploy after handover; aik does not run them.