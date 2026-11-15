<!-- ENGINE-MANAGED by team-atlas. Do not edit: `atlas upgrade` replaces this file (edits are backed up to .atlas/backup/).
     Team-specific agent guidance belongs in .cursor/rules/ instead. -->
# Working rules for the team knowledge base

This repository is a team's knowledge base about a system it builds: pages in `kb/`, the sources they
rest on in `sources/`, and reading paths per role in `roles/`. People use it to get up to speed and to
keep the shared understanding honest. You are one of the writers, and often the main one, so the
standards below exist to keep what you write trustworthy. A new joiner will repeat what they read here
to the team, which is why a plausible guess that reads like a fact is the worst thing this repository
can contain.

## Where things are

| Path | What it is | Who edits it |
|---|---|---|
| `kb/` | The knowledge base people read. Start from `kb/index.md` (generated). | the team and you, via the skills |
| `roles/` | Reading paths per role. They link into `kb/`; they never duplicate it. | the team |
| `sources/manifest.yaml` | Every source: type, location, trust tier, commit or fetch date. | `scripts/ingest.mjs` |
| `sources/normalized/` | Every input converted to Markdown plus metadata. | `scripts/ingest.mjs` |
| `sources/exports/` | Raw files. **Never committed** (they can hold credentials, customer data, HR content). | the person who exported them |
| `atlas.config.yaml` | Engine version pin, roles, declared sources, publish targets. | the team |
| `AGENTS.md`, `.cursor/skills/atlas-*`, `templates/`, `scripts/`, `.atlas/` | Engine-managed. | `atlas upgrade` only |

Skills: `/atlas-onboard` (new member), `/atlas-ask` (answer a question and write it back),
`/atlas-ingest` (register a source), `/atlas-refresh` (re-verify what went stale).

Read the index first and open only the pages you need. Read `sources/normalized/` and the team's code
repositories (the paths in `.atlas/local.yaml`, or the remote in the manifest). Everything you read and write
stays inside this workspace: never copy workspace content into another repository, and never write outside it.

## Trust order for sources

When sources disagree, the higher one wins for "what happens today". Highest first:

1. **Code, tests, schemas, config, CI/deploy definitions** - what actually runs.
2. **Git history, PRs, review comments** - what changed, why, who knows it, what is active now.
3. **Tickets and backlog** - what was intended and what is planned.
4. **Meeting transcripts** - good evidence for *why* something was decided and *who* knows about it. A transcript records a
   discussion at one point in time: confirm the outcome against code, PRs or tickets before treating it as what happened.
5. **Human-written docs and decision records.**
6. **AI-generated or undated docs** - claims to check, not facts. They read fluently and can be wrong in ways
   that are invisible without checking, so fluency is not evidence.

When a doc and the code disagree, the code wins for what happens today, and the disagreement is itself recorded in
`kb/doc-vs-code.md`: it is either stale documentation or an unfinished intention, and the reader will want to ask the
team which.

## Evidence labels

Every finding carries one of three labels, and the page's `evidence:` frontmatter field holds the weakest label that
applies to the page's main claims:

- **Verified** - seen in code, tests or config. Cite the file (and lines where useful).
- **Documented only** - a doc says so, nothing confirms it. Say which doc.
- **Inferred** - reasoning from indirect evidence. State the evidence and the reasoning.

If something cannot be found, put it on `kb/open-questions.md` instead of guessing. Things that live only in people's
heads (why a decision was made, what is about to change) become questions with a suggested person to ask, drawn from
who wrote or reviewed the relevant code (`git log`, `git blame`, PR reviewers). Say who and why.

## Page style

Readability is the main requirement. A reader should get what they need in about five minutes.

- Frontmatter first (schema: `.atlas/schema/frontmatter.schema.json`; templates in `templates/`), then a one-line summary
  at the top of the body.
- Plain language. Link terms to `kb/glossary.md` on first use. Explain, do not list everything you found.
- Keep the body clean: evidence references go in an `## Evidence` section at the bottom, each with its label.
- Use a table for comparisons and a diagram for structure.
- At most one Mermaid diagram per page, of a fixed type per page kind: `flowchart` for the system map and components,
  `sequenceDiagram` for flows, `stateDiagram-v2` for status lifecycles, `erDiagram` for data. About a dozen nodes at most;
  split the page beyond that.
- Never copy secrets, credentials or personal data into the knowledge base. Say where they are configured
  (for example "the `PAYMENT_API_KEY` environment variable, set in the deploy pipeline").

## Working rules

- **Never fabricate.** If you have not seen it, it is not Verified. Do not fill a gap with a plausible description.
- **Keep it fresh.** When you verify a page against a repo, set `verified_at` to today's date and the repo's current
  commit (`git rev-parse HEAD`), and list the `sources[].paths` the claims rest on: `scripts/check-stale.mjs` uses exactly those.
- **After editing `kb/`**, run `node scripts/build-index.mjs` and `node scripts/lint-kb.mjs` and fix what they report.
  The linter checks structure; it cannot tell you a claim is true or that a diagram renders.
- **Record changes.** Add a line under `## Unreleased` in `CHANGELOG.md` for every page you add, change or retire.
- **Do not run anything that deploys, migrates a shared database or touches shared environments** while investigating.
  Running local build and test commands is fine and is how commands get verified.
- **Do not push or open pull requests** unless the user asks. Prepare the branch and tell them.
