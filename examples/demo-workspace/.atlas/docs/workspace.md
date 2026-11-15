# Working in this workspace

Everyday commands, how the checks work, what is where. The steps for the main tasks are in the README; this is the reference.

## I want to...

| I want to... | Do this |
|---|---|
| Ask how something works | **`/atlas-ask`** (or just ask in a Cursor chat in this folder). It answers only from the sources, with citations, says so when the sources do not contain the answer (and records the question), and writes what it learned back as a new or updated page. |
| Check a page independently | **`/atlas-verify`**. A separate agent checks every statement and diagram element against the text it cites. The other skills run it before proposing changes. |
| Add sources | [sources.md](sources.md): `node scripts/ingest.mjs folder`, or **`/atlas-ingest`** for one source. |
| Bring stale pages up to date | [refresh.md](refresh.md): `node scripts/sync-sources.mjs`, then **`/atlas-refresh`**. |
| Publish a copy | [publishing.md](publishing.md): `node scripts/publish.mjs markdown\|pages\|confluence`. |
| Shorten a long requirement, epic, feature or story | **`/atlas-shape`**. It writes a one-screen version in which every line quotes the original, lists what it left out, and files a finding if the original contradicts the code. You read it and approve it. |
| Start work on a story | **`/atlas-brief`**. It generates the detail your role needs: what exists today (cited) and clearly labelled proposals. |
| Check a change against its story | **`/atlas-check`**. A verdict per acceptance criterion, each citing the change or saying "no evidence", plus files outside the brief's scope. |
| Sync documents with what was built | **`/atlas-reconcile`**. Lists every place two layers disagree as a finding; the team decides each one, then only what a decision says is wrong is updated. |
| Decide a finding or approve an artifact | In a terminal: `node scripts/findings.mjs decide F-0001 ...` and `node scripts/work.mjs approve work/<ID>/<kind>.md`. Agents cannot do either. |
| Fix or add a page by hand | Copy a template from `templates/`, fill the frontmatter, then run the three commands below. |
| Review someone's change | Every change is a pull request. Open the citations on a few statements and check they say what the page says, look at the page's review banner, check `CHANGELOG.md`. Then confirm pages you have checked: `node scripts/review.mjs kb/<page>.md` (in a terminal; it asks you to type the page title). |

After any edit to `kb/`:

```bash
node scripts/sync-status.mjs   # refreshes the review banner under each page title
node scripts/build-index.mjs   # regenerates kb/index.md from page frontmatter
node scripts/lint-kb.mjs       # citations, frontmatter, links, diagrams, secrets, index freshness
```

Ingests and refreshes are meant to go through a **pull request** that a current team member reviews. The agent prepares the branch; it does not push or merge unless you ask. CI runs lint on every pull request and a weekly freshness check.

## What the checks do and do not tell you

Three layers, each catching what the one before cannot:

| Layer | What it checks | What it cannot check |
|---|---|---|
| **Script** (`lint-kb`, runs on every pull request) | Every paragraph, list item, table row and code block has a citation. Each citation points at a real source, a real file (unedited since ingest), a line range, pull request or transcript time that exists, and a quote that appears word for word in the cited place; code citations exist at their commit (when a clone is registered). Every box and arrow in a diagram is named in a cited statement. No inferred statements (strict mode). Structure, links, secrets. | That the quote *supports* the sentence. That a source is itself right. |
| **Second agent** (`/atlas-verify`) | An independent agent, given only the page and the cited text, judges each statement (supported / partly / not supported) and each diagram box and arrow. Anything not supported is removed or becomes a question. | It is a language model: it can misjudge a paraphrase in either direction. It checks nothing the page omits. |
| **Human** (`node scripts/review.mjs`) | A teammate read the page and spot-checked it. The page then says who and when. | A person can also be wrong or in a hurry. Any later edit voids the review, shown in the banner. |

Residual risks: a paraphrase the second agent misjudges; a source that is itself wrong (the trust order and the findings register `kb/doc-vs-code.md` exist for this: the code is the evidence for what exists, and a difference is a finding for a person to decide); and everything the knowledge base simply leaves out. For work artifacts, see `WORKING-AGREEMENT.md`.

- `lint-kb` does **not** verify that a diagram renders (only `lint-kb --mermaid-cli`, with the Mermaid CLI installed, does).
- **In CI, code citations cannot be opened**, because the code repos are not checked out. `lint-kb` reports them as *unchecked* in its summary, never as passed; run `node scripts/lint-kb.mjs --require-checked` locally with your clones registered to resolve them.
- The **weekly check runs in CI where the team's code repos are not checked out**. It cannot see new commits in a repo until someone runs `node scripts/sync-sources.mjs`, so a quiet report is not proof nothing changed.

## How this workspace is laid out

```text
atlas.config.yaml          engine version pin, roles, declared sources, publish settings    (yours)
kb/                        the knowledge base people read; index.md is generated           (yours)
roles/                     reading paths per role; links into kb/, no copied content       (yours)
work/<ID>/                 one folder per work item: slim artifacts, briefs, checks         (yours; upgrade never touches it)
findings/                  one small file per mismatch; index.md is generated               (yours; upgrade never touches it)
publish/                   your site templates and the Confluence record                    (yours; upgrade never touches it)
WORKING-AGREEMENT.md       one page: stages, tiers, budgets, who decides what              (ENGINE-MANAGED)
sources/manifest.yaml      each source: type, location, trust tier, commit/fetch date      (written by ingest)
sources/normalized/        every input converted to Markdown plus metadata                 (written by ingest)
sources/exports/           raw files; NOT in git (see below)
CHANGELOG.md               what changed in this team's knowledge                           (yours)
.github/workflows/         lint on PR, weekly freshness check                              (yours; edit freely)
AGENTS.md  .cursor/skills/atlas-*  templates/  scripts/  .atlas/      ENGINE-MANAGED: replaced by `atlas upgrade`; do not edit
```

**Engine-managed files** are exactly those listed in `.atlas/engine.lock.json`. If you edit one by hand, `atlas upgrade` saves your version under `.atlas/backup/` (git-ignored) and replaces it. Team-specific agent guidance goes in `.cursor/rules/` (not managed). The engine version this workspace is on is `engine_version` in `atlas.config.yaml`. To move to a newer one, someone with the `atlas` command (install it once per machine, see [team-atlas](https://github.com/chauthehienp3c1/team-atlas)) runs `atlas self-update`, then `atlas upgrade .` in this folder, and sends the diff as a pull request.

## Privacy and isolation

- **Raw exports are never committed.** Confluence, OneDrive and Rally exports often contain credentials, customer data or HR content, so `sources/exports/` is git-ignored; only the manifest and the normalized Markdown are committed. Read a normalized file before committing it, and remove anything that should not live in git.
- **Never copy secrets, credentials or personal data into `kb/`.** Say where they are configured instead. The linter catches common token shapes only.
- The skills read and write **only inside this workspace** (and read the code repos you point them at). Nothing flows from here into the engine repository or into other teams' workspaces.
- Your clone paths for the team's code repos and exported files are in `.atlas/local.yaml`, which is git-ignored (it differs per machine).

## Commands

| Command | What it does |
|---|---|
| `node scripts/doctor.mjs [--require-sources]` | Checks config, engine files, manifest, `.gitignore`, and the tools adapters need |
| `node scripts/ingest.mjs folder [dir]` | Ingests every `.md`, `.pdf`, `.vtt`, `.txt` in a folder (default `sources/exports`) |
| `node scripts/ingest.mjs <type> <input> --id <id>` | Registers and normalizes one source (`--help` for all adapters) |
| `node scripts/ingest.mjs locate <id> <clone>` | Records where your clone of a code repo is |
| `node scripts/sync-sources.mjs [--pull]` | Brings sources up to date, then lists pages out of date |
| `node scripts/check-stale.mjs [--format markdown\|json]` | Lists pages out of date relative to their sources |
| `node scripts/publish.mjs markdown\|pages\|confluence` | One-way copies of the pages |
| `node scripts/build-index.mjs [--check]` | Regenerates (or checks) `kb/index.md` |
| `node scripts/lint-kb.mjs [--strict] [--require-checked] [--mermaid-cli]` | Lints the knowledge base, including citations |
| `node scripts/sync-status.mjs [--check]` | Refreshes the review-status banner under each page title |
| `node scripts/cite.mjs show\|find\|code ...` | Finds the exact lines, PR numbers and timestamps to cite |
| `node scripts/verify-packet.mjs <page>` / `verify-stamp.mjs <page> --report ...` | Used by `/atlas-verify` |
| `node scripts/review.mjs <page>` | A person records that they reviewed a page (interactive terminal only) |

Each script has `--help`. There are no dependencies to install: scripts use only Node's standard library.
