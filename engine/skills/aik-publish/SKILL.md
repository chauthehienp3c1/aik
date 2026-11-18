---
name: aik-publish
description: Publishes the team knowledge base as a website preview, a plain Markdown copy, or Confluence pages. When the workspace uses a publish-site adapter (team skill, MCP or CLI), aik exports a handover bundle and stops — the team skill owns template, build, preview and deploy. Otherwise aik builds the bundled or custom Docusaurus template locally. Never deploys from this skill (aik never deploys; team skills may). Use when someone wants to publish, share, preview or put the knowledge base on a website, GitHub Pages or Confluence.
disable-model-invocation: true
---

# Aik publish

**Standards:** When `standards_dir` is present in `aik resolve --json`, read `standards_dir/playbooks/knowledge-work/playbook.md` first; otherwise follow `AGENTS.md`.

Publishing makes a **one-way copy** of the pages. The workspace in git stays the only place anyone edits; a copy is never read back. You build and preview; **you never deploy**.

Work from the workspace root. `AGENTS.md` and `.aik/publishers/README.md` hold the rules the publishers keep.

Before you write, check whether another agent is working in this workspace: if a script refuses with "another aik command is writing to this workspace", stop and tell the person, do not retry in a loop.

## 1. Publish-site adapter first (handover)

Run `node scripts/adapters.mjs list` (or read `adapters:` in `aik.config.yaml`). If `publish-site` is a **skill**, **mcp** or **cli** provider (not `manual` or `off`), this is a **handover** — do **not** ask website vs Markdown vs Confluence for site work, do **not** ask for a Docusaurus template, and do **not** run npm, `--serve`, or `--deploy` from aik:

1. Run `node scripts/publish.mjs site` only (no `--template`, no `--serve`, no `--deploy`).
2. Tell the person in **two lines** what was generated (`export_dir`, page count, `manifest: …/handover.json`) and where it lives.
3. Read `team_skill` from the output (full path to `SKILL.md` when the provider is a skill) and **follow that skill next** with the bundle dir. From that point the **team skill** decides template, static site generator, repository, branch, preview and deploy; **its** rules govern where it writes output. aik's rule "never deploy" applies only to **aik's** commands, not to what the team skill does after handover.

Then stop — **zero further aik questions** about website vs Markdown, Docusaurus template, npm, `--serve`, or `--deploy`. No further aik publish steps.

## 2. What do they want? (no publish-site adapter)

When `publish-site` is `manual` (default), ask what they want:

- A **website** (the default, and what "publish", "preview" or "GitHub Pages" mean): sections 3 to 6 below.
- A **plain Markdown copy**: `node scripts/publish.mjs markdown`, then say where it is (`_markdown/`) and that it is a generated copy to leave out of git unless they mean to commit it.
- **Confluence pages**: needs a space and a token the person sets in their own environment. Run `node scripts/publish.mjs confluence` (it only shows a plan and sends nothing), read them the plan, and tell them that sending is `aik publish confluence --apply`, run by them; the token is never written anywhere. Details: `.aik/docs/publishing.md`.

If it is not clear, ask in one question card: website (Recommended) / Markdown copy / Confluence.

When they want their own publisher but `publish-site` is not set yet, ask in **one `AskQuestion` card**:

1. **Register a team publish skill** (Recommended) — `aik adapters set publish-site skill:<name>` with `provides: [site.publish]` in `adapters/<name>/SKILL.md`; then the handover path above.
2. **Use aik's Docusaurus flow** — sections 2–5 below (`--template` optional).
3. **Shortcut: `publish.site.command`** — only if they need aik to stage Docusaurus-shaped files and run one shell command (see `.aik/docs/publishing.md`); do not use this when `publish-site` adapter is already set.

## 2. The site template, first time only

Read `publish:` in `aik.config.yaml`. If the `site` entry already has a `template`, use it and say which. If not, ask once in **one Cursor question card** (the `AskQuestion` tool; a numbered list in chat if the card is unavailable):

1. **The bundled default template** (Recommended).
2. **A template from a GitHub repository**: the person types `owner/name` in Other. It is cloned with their own git login and pinned to a commit.
3. **A folder of their own**: the person types the path in Other.

**A template is code that npm runs while the site builds.** For choices 2 and 3, say so plainly and only go on if the person trusts the source. Then record the choice by building with it: `node scripts/publish.mjs site --template <default | owner/name | folder>` (it records the choice in `aik.config.yaml` once the template can build; a stock Docusaurus project without aik wiring is fine — aik adapts it in the staging copy only. A template that truly cannot build is refused with a specific list of what to add and why; nothing is recorded: report that list).

## 3. Build

```bash
node scripts/publish.mjs site
```

It needs Node.js 20+ and npm on this machine; if either is missing the output says so, and you tell the person to install Node.js (https://nodejs.org) and run it again. The first build installs the site's dependencies (about a minute); later builds skip that. It checks `lint-kb` first and refuses with the problems if the knowledge base does not lint clean: report them, do not try to publish around them.

### When exit code is 12 (template environment variables)

Custom templates sometimes read `process.env` in `docusaurus.config.*`. If aik cannot set every name confidently, **`node scripts/publish.mjs site` exits 12** and nothing is built. Run with `--json` on the same command to get a machine-readable list (`unresolved`: `name`, `suggested`, `source`, `confidence`).

1. Ask in **one `AskQuestion` card**: for each unresolved name, option **Use suggested value — `<value>` (Recommended)** when `suggested` is non-empty, plus **Other** for a different value. Combine every name into one card when possible (multi-pick or one question listing all names).
2. Merge answers into `aik.config.yaml` under the `site` publish entry:

   ```yaml
   publish:
     - target: site
       env:
         GITHUB_ORGANISATION: acme
   ```

   (Keep existing `template`, `include`, and other keys on that entry.)
3. Run `node scripts/publish.mjs site` again.

Say plainly when the build fails or env is missing: **the site was not published.**

## 4. Relay the preview

Read the output to the person: how many pages were built, what was left out on purpose (pages listed under `exclude:` and pages not filled in yet), how many links point at pages that are not published (they show as plain text with a note), and any Docusaurus warning. Mention the **landing page with offline search**, the **All pages** catalogue, and **clickable citations** when relevant; note `clickable_citations: false` on the `site` publish entry if they must not link into private repos. Then give them exactly how to look at it: the folder printed after "To look at it" (by default `.aik/site`) and the command

```bash
cd <that folder> && npm run serve
```

then open <http://localhost:3000>. (`aik publish site --serve` builds and serves in the foreground.) The preview is for localhost only: opening the HTML file directly does not render it.

## 5. Deploying is theirs

**Never run `--deploy`.** It puts the site on the internet, and it needs the person at their own terminal to type the repository name. Tell them, in your own words, once they have looked at the preview:

- the command: `aik publish site --deploy`, run in this workspace, which asks them to confirm before it publishes anything;
- that on most GitHub plans a Pages site is public even when the repository is private; that Pages for a private repository needs GitHub Pro, Team or Enterprise at all; and that only Enterprise Cloud can make a Pages site private;
- that it pushes a `gh-pages` branch of the workspace's own remote, changes no repository setting, and afterwards tells them the one setting to switch on (Settings > Pages > Source: Deploy from a branch > `gh-pages`).

Never edit the generated site or `.aik/site/` by hand, and never change `include` / `exclude` under `publish:` for the person: if they want a page that is left out included, show them the setting in `aik.config.yaml` and let them decide.
