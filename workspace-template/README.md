# {{team}} knowledge base (`{{name}}`)

A shared, checked-in understanding of the system the {{team}} team builds: how it is put together, how the main flows work, why it is the way it is,
and what is still unknown. It exists so that a new member can catch up fast, and so that current members keep one trustworthy picture instead of
scattered, ageing documents.

Everything here is Markdown (with Mermaid diagrams) in git. Pages say how sure they are: **Verified** (seen in code, tests or config),
**Documented only** (a doc says so), or **Inferred** (reasoned, with the evidence stated). Anything nobody could find out is on the
[open questions](kb/open-questions.md) list instead of being guessed.

> **Current state of this workspace:** created with team-atlas {{engine_version}} on {{date}}. The pages under `kb/` are **placeholders until someone fills them in**;
> nothing here has been checked yet. Start with `/atlas-onboard`.

## If you are new to the team

1. Clone this repository and open the folder in [Cursor](https://cursor.com). Nothing else to install beyond Node 18+ and git
   (`node scripts/doctor.mjs` checks, and tells you what an optional tool is needed for).
2. In Cursor's agent chat, run **`/atlas-onboard`**. It asks your role, background, first task, how much time you have and what sources exist outside the repo,
   then walks you through in stages: map the sources, a ten-minute orientation, depth for your role, your first task. It stops after each stage so you can steer.
3. Read your reading path in [`roles/`](roles/): [developer](roles/developer.md), [tech lead](roles/tech-lead.md), [BA / product](roles/ba-product.md),
   [designer](roles/designer.md), [QA](roles/qa.md). The [index](kb/index.md) lists every page by topic and by role.
4. Once the knowledge base has content, `/atlas-onboard` reads it first and only adds what your role is missing.
5. [`CHANGELOG.md`](CHANGELOG.md) is "what changed since I last looked".

## If you are a current member

| I want to... | Do this |
|---|---|
| Ask how something works | **`/atlas-ask`** (or just ask in a Cursor chat in this folder). It checks the knowledge base, then the sources, answers with evidence labels, and writes what it learned back as a new or updated page. |
| Add a source (repo, doc, transcript, PRs) | **`/atlas-ingest`**. Put raw files in `sources/exports/` first. See [adapters](.atlas/adapters/README.md) for what each input type needs. |
| Bring stale pages up to date | **`/atlas-refresh`**. It uses `node scripts/check-stale.mjs` to find what is out of date and re-verifies only those pages. |
| Fix or add a page by hand | Copy a template from [`templates/`](templates/), fill the frontmatter, then run the two commands below. |
| Review someone's change | Every change is a pull request. Check the evidence labels and `## Evidence` section, spot-check a claim or two, check `CHANGELOG.md`. |

After any edit to `kb/`:

```bash
node scripts/build-index.mjs   # regenerates kb/index.md from page frontmatter
node scripts/lint-kb.mjs       # frontmatter, links, diagrams, secrets, index freshness
```

Refreshes and ingests are meant to go through a **pull request** that a current team member reviews. The agent prepares the branch; it does not push or merge unless you ask.
CI runs [lint on every pull request](.github/workflows/atlas-lint.yml) and a [weekly freshness check](.github/workflows/atlas-stale-check.yml).

### What the checks do and do not tell you

- `lint-kb` verifies structure: frontmatter against the schema, evidence rules (a "verified" page must cite a repo; a repo source needs a commit), roles and sources exist, internal
  links resolve, diagrams are of the allowed type for the page kind and not oversized, nothing resembles a common secret, the index is current.
  It does **not** verify that a diagram renders (only `lint-kb --mermaid-cli`, with the Mermaid CLI installed, does), that any claim is true, or that a "verified" page really was checked. That is review's job.
- The **weekly check runs in CI where the team's code repos are not checked out**. It reports documents that changed after pages were verified, repo commits that differ from the manifest's, unknown sources and
  pages not re-verified in 90 days. It cannot see new commits in a repo until someone re-ingests it, so a quiet report is not proof nothing changed. Run `node scripts/check-stale.mjs` locally, with your clones registered, for confirmed answers.

## How this workspace is laid out

```text
atlas.config.yaml          engine version pin, roles, declared sources, publish targets   (yours)
kb/                        the knowledge base people read; index.md is generated           (yours)
roles/                     reading paths per role; links into kb/, no copied content       (yours)
sources/manifest.yaml      each source: type, location, trust tier, commit/fetch date      (written by ingest)
sources/normalized/        every input converted to Markdown plus metadata                 (written by ingest)
sources/exports/           raw files; NOT in git (see below)
CHANGELOG.md               what changed in this team's knowledge                           (yours)
.github/workflows/         lint on PR, weekly freshness check                              (yours; edit freely)
AGENTS.md  .cursor/skills/atlas-*  templates/  scripts/  .atlas/      ENGINE-MANAGED: replaced by `atlas upgrade`; do not edit
```

**Engine-managed files** are exactly those listed in `.atlas/engine.lock.json`. If you edit one by hand, `atlas upgrade` saves your version under `.atlas/backup/` (git-ignored) and replaces it.
Team-specific agent guidance goes in `.cursor/rules/` (not managed).
Engine version here: **{{engine_version}}** (`engine_version` in `atlas.config.yaml`). To move to a newer engine, someone with a clone of
[team-atlas]({{engine_source}}) runs `git fetch --tags && git checkout vX.Y.Z` there, then `bin/atlas upgrade <path-to-this-workspace>`, and sends the diff as a pull request.

## Privacy and isolation

- **Raw exports are never committed.** Confluence, OneDrive and Rally exports often contain credentials, customer data or HR content, so `sources/exports/` is git-ignored; only the manifest and the normalized Markdown are committed.
  Read a normalized file before committing it, and remove anything that should not live in git.
- **Never copy secrets, credentials or personal data into `kb/`.** Say where they are configured instead. The linter catches common token shapes only.
- The skills read and write **only inside this workspace** (and read the code repos you point them at). Nothing flows from here into the engine repository or into other teams' workspaces.
- Your clone paths for the team's code repos are in `.atlas/local.yaml`, which is git-ignored (it differs per machine).

## Commands

| Command | What it does |
|---|---|
| `node scripts/doctor.mjs` | Checks config, engine files, manifest, `.gitignore`, and the tools adapters need |
| `node scripts/build-index.mjs [--check]` | Regenerates (or checks) `kb/index.md` |
| `node scripts/lint-kb.mjs [--strict] [--mermaid-cli]` | Lints the knowledge base |
| `node scripts/check-stale.mjs [--format markdown\|json]` | Lists pages out of date relative to their sources |
| `node scripts/ingest.mjs <type> <input> --id <id>` | Registers and normalizes a source (`--help` for all adapters) |

Each script has `--help`. There are no dependencies to install: scripts use only Node's standard library.
