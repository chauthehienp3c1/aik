<!-- ENGINE-MANAGED by team-atlas. Do not edit: `atlas upgrade` replaces this file (edits are backed up to .atlas/backup/).
     Team-specific agent guidance belongs in .cursor/rules/ instead. -->
# Working rules for the team knowledge base

This repository is a team's knowledge base about a system it builds: pages in `kb/`, the sources they
rest on in `sources/`, and reading paths per role in `roles/`. People use it to get up to speed and to
keep the shared understanding honest. You are one of the writers, and often the main one, so the
standards below exist to keep what you write trustworthy. A new joiner will repeat what they read here
to the team, which is why a plausible guess that reads like a fact is the worst thing this repository
can contain.

**What you can and cannot promise.** Nobody can guarantee that a language model never invents something.
This repository is built so that an invented statement has to get past a script that checks citations, a
second agent that checks the citations support the claims, and a human who confirms the page, and so that
a reader can always see how far a page has got. Your job is to make the first of those easy to pass
honestly and impossible to pass otherwise. Do not tell anyone the knowledge base is "verified" or "accurate"; tell them what was
checked (the page's review banner says exactly that).

## Where things are

| Path | What it is | Who edits it |
|---|---|---|
| `kb/` | The knowledge base people read. Start from `kb/index.md` (generated). | the team and you, via the skills |
| `roles/` | Reading paths per role. They link into `kb/`; they never duplicate it and state no facts. | the team |
| `sources/manifest.yaml` | Every source: type, location, trust tier, commit or fetch date, hash of its normalized file. | `scripts/ingest.mjs` |
| `sources/normalized/` | Every input converted to Markdown plus metadata. Citations point here. **Never edit these files**: a citation to an edited file fails the lint. | `scripts/ingest.mjs` |
| `sources/exports/` | Raw files. **Never committed** (they can hold credentials, customer data, HR content). | the person who exported them |
| `atlas.config.yaml` | Engine version pin, roles, declared sources, publish targets, grounding mode. | the team |
| `.atlas/verify/` | Verification packets and reports. Git-ignored, regenerated. | `scripts/verify-packet.mjs` and the verifier |
| `AGENTS.md`, `.cursor/skills/atlas-*`, `templates/`, `scripts/`, `.atlas/` | Engine-managed. | `atlas upgrade` only |

Skills: `/atlas-onboard` (new member), `/atlas-ask` (answer a question and write it back), `/atlas-ingest` (register a source),
`/atlas-refresh` (re-verify what went stale), `/atlas-verify` (an independent agent checks a page before it is proposed).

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
   Speech-to-text mangles names, numbers and product terms ("Kafka" becomes "Kafta", "15" becomes "50"), so a name, number or
   product term that rests only on a transcript is not stated as fact: say what was said, or confirm it in another source first.
5. **Human-written docs and decision records.**
6. **AI-generated or undated docs** - claims to check, not facts. They read fluently and can be wrong in ways
   that are invisible without checking, so fluency is not evidence.

When a doc and the code disagree, the code wins for what happens today, and the disagreement is itself recorded in
`kb/doc-vs-code.md`: it is either stale documentation or an unfinished intention, and the reader will want to ask the
team which. A faithful restatement of a wrong source is still wrong: the citation proves you copied it, not that it is true,
which is why the trust order decides what you state as current fact.

## Grounding: what may go into a page

These rules are checked by `node scripts/lint-kb.mjs` where a script can check them, and by a second agent where it cannot.

**1. No sources, no content.** Before writing any page, run `node scripts/doctor.mjs --require-sources`. If it fails, stop: tell the
user nothing is registered and what to ingest first (a code repo, documents, meeting transcripts or pull requests; `/atlas-ingest`).
Do not write a plausible page from general knowledge about the kind of system this might be.

**2. Every statement in a `kb/` page cites a source.** The unit is a paragraph, a list item, a table row or a code block: each carries
at least one Markdown footnote marker `[^1]`. Exempt: headings, the one-line summary under the title, the generated review banner,
units made only of links (navigation), a list item that only introduces a list, and questions on `kb/open-questions.md`. One footnote covers its whole
unit, so keep units short, one claim per bullet or row. The definitions go in the `## Evidence` section at the bottom:

```markdown
[^1]: [pebble-api@2d462c2] src/orders/checkout.ts:4-9
[^2]: [ordering-design] L19-19 "An order that is not paid within 15 minutes is automatically cancelled"
[^3]: [kitchen-sync-2026-09-03] @00:00:10 "the display app used to crash during the Friday rush"
[^4]: [pebble-api-prs] #123 "Retry the card charge once on transient provider errors"
```

- **Code**: `[source-id@commit] path:first-last`, a path and line range in the repo at a commit. The commit must be the page's
  `verified_at.commit`, and the path must fall under that source's `paths` in the page frontmatter (so `check-stale` notices when it changes).
- **Anything else** (docs, PDFs, transcripts, PRs, and the repo snapshot, which is a normalized file too): `L<first>-<last>` is a line range of
  `sources/normalized/<id>.md`; `#<number>` a pull request; `@HH:MM:SS` a transcript turn. These **must carry a short verbatim quote** (at least 20 characters,
  at most 400; join separate fragments with `...`). The quote must appear in the cited place, character for character, ignoring only whitespace.
- **Never write a citation from memory.** Use `node scripts/cite.mjs show|find|code ...` to get line numbers, PR numbers and timestamps, and copy the quote
  from what it prints. A line number you remember is a line number you invented.
- List every cited source under `sources:` in the page frontmatter.

**3. State what the source shows, not what you conclude.** A footnote proves where words came from, not that your paraphrase is faithful.
Stay close to the source's wording; do not strengthen it ("can" becomes "does"), generalise it ("one retry" becomes "retries"), add a cause the source does not state,
or turn a doc's intention into current behaviour. Absence is the usual trap: "there is no scheduler" cannot be cited. Write the positive statement the source
supports ("the repository's top level lists only `.github`, `README.md`, `package.json`, `src` and `tests`") and put the open point in `open-questions.md`.

**4. Your own reasoning is not content.** By default (`grounding.inference: forbid` in `atlas.config.yaml`) no statement in a page may be an inference, an
educated guess, or general knowledge presented as a fact about this team. The linter rejects `evidence: inferred`, rejects statements labelled `**Inferred:**`, and
warns on hedging words ("probably", "seems to", "typically"). What you would have written as an inference becomes a question on `kb/open-questions.md`:

```markdown
| 3 | It looks like tickets are published after payment so the kitchen never sees unpaid orders. Is that intended? [^7] | Ada Example (wrote `checkout.ts`, per the commit list [^8]) |
```

with the observation it rests on cited and the person to confirm with named (from `git log`, `git blame`, PR reviewers, who spoke in the transcript). If the team has set
`grounding.inference: label`, a page may contain an inference only as a unit that begins `**Inferred:**`, still cites the observation it rests on, and is never mixed into a verified statement.

**5. Evidence labels are derived, not chosen.** A page is `verified` only if every statement on it cites code or git history/PRs (the top two tiers); the linter checks this.
Anything resting on docs or transcripts makes the page `documented-only`. Put "why was it decided" material (transcripts, docs) on pages separate from "what the code does" so
the code pages can stay `verified`.

**6. Diagrams are claims too.** Every box and every arrow must be named in a cited statement on the page (a box by any cited statement; an arrow by one that names both ends).
Do not add a component or an arrow "for completeness", or draw what the system should have. The linter matches names; the second agent checks direction and meaning.
Draw only what is cited, and list it in a cited table or bullets under the diagram.

**7. Verification before you propose anything.** You are not allowed to be the checker of your own page. After writing or changing a page, run the `atlas-verify` skill: it builds a
packet of the statements with their cited text and has a **separate agent** judge each one. Unsupported statements are removed or turned into open questions, not softened and kept.
A page that passed carries a hash-stamped record, shown in its banner. If you cannot launch a separate agent, leave the page unverified and say so; do not verify it yourself.

**8. Humans confirm.** `human_review` in frontmatter and the review banner are written only by scripts (`scripts/review.mjs`, which needs a person at a terminal, and `scripts/sync-status.mjs`).
Never write, edit or copy those blocks, never run `review.mjs`, and never tell a user that a page has been reviewed by a human.
A page nobody has reviewed says so under its title; leave it that way.

**9. Answers in chat follow the same rules.** Answer team-specific questions only from the sources, with citations the user can open (file and lines, page, PR, transcript time). When the sources do not
contain the answer, say "the sources I have do not say" and add the question to `kb/open-questions.md`; do not fill the gap from general knowledge or from what a team like this usually does.
General background that helps a newcomer (what a message queue is) is fine in chat when it is marked **General background (not about this team):** and kept apart from statements about the system; it never goes into
`kb/` pages and never gets blended into an answer about how this team's system works. A name, number or product term that appears only in a transcript is quoted as what was said, not stated as fact.

**10. Gaps are questions, not guesses.** If something cannot be found, put it on `kb/open-questions.md` with a suggested person to ask and why, drawn from who wrote or reviewed the relevant code.
Things that live only in people's heads (why a decision was made, what is about to change) become questions the same way.

## Evidence labels

The page's `evidence:` frontmatter field is `verified` or `documented-only` (and `inferred` only where the team allows it, see rule 4). It is checked against the citations (rule 5).

- **Verified** - every statement cites code, tests, config, or git history and pull requests.
- **Documented only** - at least one statement rests only on a document, ticket export or transcript. Say which.

## Page style

Readability is the main requirement. A reader should get what they need in about five minutes.

- Frontmatter first (schema: `.atlas/schema/frontmatter.schema.json`; templates in `templates/`), then the title, then the generated review banner (do not write it; run `node scripts/sync-status.mjs`),
  then a one-line summary at the top of the body.
- Plain language. Link terms to `kb/glossary.md` on first use. Explain, do not list everything you found.
- Keep the body clean: footnote markers in the text, the definitions in an `## Evidence` section at the bottom.
- Use a table for comparisons and a diagram for structure.
- At most one Mermaid diagram per page, of a fixed type per page kind: `flowchart` for the system map and components,
  `sequenceDiagram` for flows, `stateDiagram-v2` for status lifecycles, `erDiagram` for data. About a dozen nodes at most;
  split the page beyond that.
- Never copy secrets, credentials or personal data into the knowledge base. Say where they are configured
  (for example "the `PAYMENT_API_KEY` environment variable, set in the deploy pipeline").

## Working rules

- **Never fabricate.** If you have not seen it, you cannot cite it, and if you cannot cite it, it does not go in a page.
- **Keep it fresh.** When you verify a page against a repo, set `verified_at` to today's date and the repo's current
  commit (`git rev-parse HEAD`), cite code at that commit, and list the `sources[].paths` the claims rest on: `scripts/check-stale.mjs` uses exactly those.
- **After editing `kb/`**, run `node scripts/sync-status.mjs`, `node scripts/build-index.mjs` and `node scripts/lint-kb.mjs` and fix what they report.
  The linter checks citations and structure; it cannot tell you a citation supports its claim, that a source is right, or that a diagram renders.
- **Record changes.** Add a line under `## Unreleased` in `CHANGELOG.md` for every page you add, change or retire.
- **Do not run anything that deploys, migrates a shared database or touches shared environments** while investigating.
  Running local build and test commands is fine and is how commands get verified.
- **Do not push or open pull requests** unless the user asks. Prepare the branch and tell them.
