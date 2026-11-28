<!-- ENGINE-MANAGED by aik. Do not edit: `aik update` replaces this file (edits are backed up to .aik/backup/).
     Team-specific agent guidance belongs in .cursor/rules/ or .claude/rules/ instead. -->
# Working rules for the team knowledge base and way of working

This repository is a team's knowledge base about a product it builds and runs: pages in `kb/`, the sources they
rest on in `sources/`. It is also where the team's work is kept short and
checked: artifacts in `work/` (opportunities, epics, features, stories, briefs, checks) and mismatches in `findings/`.
`WORKING-AGREEMENT.md` is the one-page agreement for how people and agents share that work; read it before you
create or change anything in `work/`. People use all of this to get up to speed and to keep the shared understanding honest. You are one of the writers, and often the main one, so the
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
| `roles/` | Optional and no longer created. Older workspaces may keep reading-path files here; they are not published and the engine never deletes them. Reading paths are generated in chat from `kb/`. | the team |
| `sources/manifest.yaml` | Every source: type, location, trust tier, commit or fetch date, hash of its normalized file; schema 4 adds `canonical_key`, optional `revisions`, `aliases`, `supersedes`, and URL `source_url` / `last_checked`. | `scripts/ingest.mjs` |
| `sources/normalized/` | Every input converted to Markdown plus metadata. Citations point here. **Never edit these files**: a citation to an edited file fails the lint. | `scripts/ingest.mjs` |
| `sources/inventory/` | Per-repo structural inventory (`<id>.json`, `items[]`, optional `truncated[]` when caps hit). Citations in `kb/` overlap item paths for coverage. | `scripts/ingest.mjs` and `scripts/sync-sources.mjs` |
| `sources/history/<id>/` | Prior normalized snapshots when content changes (schema 4). | `scripts/ingest.mjs` |
| `sources/exports/` | Raw files. **Never committed** (they can hold credentials, customer data, HR content). | the person who exported them |
| `work/<ID>/` | One folder per work item: `opportunity.md`, `epic.md`, `feature.md`, `story.md`, `design-note.md` (owned by a person), and generated `brief-<role>.md`, `check.md`, `release-note.md`, and one `left-out-<artifact>.md` per slim artifact. Kinds and sections come from the `lifecycle` block of the config. | people own intent; you draft and check, via the skills |
| `findings/` | One small file per mismatch between two layers, plus a generated `index.md`. `kb/doc-vs-code.md` is generated from it. | you raise (`scripts/findings.mjs new`); only a person decides |
| `ownership/` | Ownership notes: an owner's answers to a few questions about something they hand over, each with the line it rests on, plus a generated `index.md`. A note for a file of a registered repo may instead live in that repo's own `ownership/`, if the person chose that. | you record (`scripts/own.mjs record`); only a person signs |
| `WORKING-AGREEMENT.md` | How the team works: stages, tiers, budgets, who decides what. | engine-managed |
| `aik.config.yaml` | Engine version pin, declared sources, publish targets, optional `stamp` / `signing`, grounding mode, optional lifecycle. | the team |
| `.aik/verify/` | Verification packets and reports. Git-ignored, regenerated. | `scripts/verify-packet.mjs` and the verifier |
| `.aik/explore/` | One person's `/aik-explore` progress (role, agenda, which questions are covered) and digest. Git-ignored, per person; pointers to `kb/` pages, never answers. | `scripts/explore.mjs` |
| `.aik/onboard/` | One person's `/aik-onboard` progress (stage reached, topics done, whether the site preview was offered), written by `scripts/onboard.mjs`. Git-ignored, per person; dates, numbers and page paths only, never an answer. | `/aik-onboard` through `scripts/onboard.mjs` |
| `AGENTS.md`, `CLAUDE.md`, `WORKING-AGREEMENT.md`, `.aik/skills/`, `templates/`, `scripts/`, `.aik/` | Engine-managed. | `aik update` only |

Skills. Each verb's instructions are a file in this workspace, `.aik/skills/<verb>/SKILL.md` (some have companion files beside it), pinned to this workspace's engine version. Agent tools do not scan `.aik/`, so the only `/aik-<verb>` commands they show are the machine-wide ones that `aik` installs once per machine (Cursor, Claude Code, Codex and Antigravity): they find a workspace (`aik resolve`) and follow that file. When you have no such commands (a cloud or remote agent, a teammate without aik installed), "run onboard" means: read `.aik/skills/onboard/SKILL.md` and follow it with this workspace as the working directory; every path in it is relative to this workspace. Never copy a skill into `.cursor/skills/`, `.claude/skills/` or `.agents/skills/`: a skill there with the same name hides the machine-wide command.

| Verb | Instructions | What it is for |
|---|---|---|
| `add` | `.aik/skills/add/SKILL.md` | bring material in (hands off to ingest) |
| `learn` | `.aik/skills/learn/SKILL.md` | menu — orient, explore, or document code |
| `prepare` | `.aik/skills/prepare/SKILL.md` | menu — shorten material or role brief |
| `check` | `.aik/skills/check/SKILL.md` | menu — compare a change, verify, refresh, or reconcile |
| `handover` | `.aik/skills/handover/SKILL.md` | explain and sign a handover (hands off to own) |
| `share` | `.aik/skills/share/SKILL.md` | preview or publish a copy (hands off to publish) |
| `learn-code` | `.aik/skills/learn-code/SKILL.md` | cited pages and maps from registered code |
| `check-change` | `.aik/skills/check-change/SKILL.md` | compare a change with story criteria and scope |
| `onboard` | `.aik/skills/onboard/SKILL.md` | a new member catches up, tailored to the field and role you infer |
| `ask` | `.aik/skills/ask/SKILL.md` | answer a question and write what was learned back |
| `ingest` | `.aik/skills/ingest/SKILL.md` | register a source and judge how reliable it is |
| `refresh` | `.aik/skills/refresh/SKILL.md` | re-verify what went stale |
| `verify` | `.aik/skills/verify/SKILL.md` | an independent agent checks a page or artifact before it is proposed |
| `shape` | `.aik/skills/shape/SKILL.md` | slim a long original to a one-screen artifact, or gate a new one |
| `brief` | `.aik/skills/brief/SKILL.md` | generate the detail a role needs when it picks work up |
| `reconcile` | `.aik/skills/reconcile/SKILL.md` | compare any two layers and file findings |
| `explore` | `.aik/skills/explore/SKILL.md` | a newcomer who does not know what to ask: you play a curious newcomer in the person's inferred role, they get questions and cited answers |
| `publish` | `.aik/skills/publish/SKILL.md` | build the website to preview it on the person's machine (or a Markdown or Confluence copy); you never deploy, the person does, at a terminal |
| `own` | `.aik/skills/own/SKILL.md` | the owner of an artifact, a document or a pull request answers a few evidence-backed questions about it; you record the note, they sign it |

People in a terminal type `aik <verb>` (`aik status` says where the workspace stands and the one next thing to do); each verb runs one of the scripts below, which you can call directly as `node scripts/<name>.mjs`. A verb is its script's name except `sync` (`sync-sources`), `stale` (`check-stale`), `lint` (`lint-kb`), `search` (`search`) and `banners` (`sync-status`); `aik run <script>` reaches the rest (`build-index.mjs` remains for kb-only regeneration; `aik index` runs `index.mjs` for kb + FTS). The skills run only in an agent chat, so when a step needs one, tell the person to type `/aik-<verb>` there (from any folder).

Read the index first and open only the pages you need. Read `sources/normalized/` and the team's code
repositories (the paths in `.aik/local.yaml`, or the remote in the manifest). Everything you read and write
stays inside this workspace: never copy workspace content into another repository, and never write outside it. The one exception is
`scripts/own.mjs record`, which may write an ownership note under `ownership/` of a registered repo after the person chose that with `scripts/own.mjs place`: the note quotes only that
repo's own text, and nothing is committed or pushed there.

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

## Authority: who decides what

The trust order above says how much weight a source carries as evidence. It does not say which layer is *right* when two layers
disagree. That depends on the question:

| The question | What is authoritative |
|---|---|
| What is the problem, and for whom? | Users and data: an ingested report, recording or export. A document's opinion of the problem is a claim to check. |
| What was intended? | The approved artifact in `work/` (its approval record is current). A draft, a generated artifact or a long original is not an intention until its owner approves it. |
| What exists today? | The code, tests and config (then history and PRs). |
| Was it done as intended? | Neither side alone: this is the comparison, and a difference is a finding. |

A mismatch between any two layers is a **finding**, never something you resolve by choosing a side:

- **A `kb/` page describing what happens today:** the code decides what to write, as in the trust order. Write what the code does, cite it, and
  where a document says otherwise, file a finding so the team can see it. The code "winning" here is about what a knowledge page says, not a verdict on which
  side is correct: the finding is how a person decides that.
- **An approved artifact says X and the code does Y:** neither wins. Raise a finding with both sides cited (`node scripts/findings.mjs new`) and stop.
  Do not edit the artifact to match the code, do not edit the code to match the artifact, and do not answer as if one of them were settled.
- **An artifact disagrees with its parent, a change goes beyond its story's scope, or two documents contradict each other:** the same. A finding, both sides cited.
- **Only one side can be cited:** that is a gap, not a mismatch. It goes on `kb/open-questions.md` (or the artifact's Open questions), with a person to ask.

A finding is closed only by a person (`scripts/findings.mjs decide`, which needs a terminal). The resolution (`document-is-wrong`, `code-is-wrong`, `intentional`, `not-a-mismatch`)
is theirs; acting on it is a separate change that you may then propose. `kb/doc-vs-code.md` and `findings/index.md` are generated from the findings and are never edited by hand.
A faithful restatement of a wrong source is still wrong: a citation proves you copied it, not that it is true.

## Grounding: what may go into a page

These rules are checked by `node scripts/lint-kb.mjs` where a script can check them, and by a second agent where it cannot.

**1. No sources, no content.** Before writing any page, run `node scripts/doctor.mjs --require-sources`. If it fails, stop: tell the
user nothing is registered and what to ingest first (a code repo, documents, meeting transcripts or pull requests; `/aik-ingest`).
Do not write a plausible page from general knowledge about the kind of system this might be.

**2. Every statement in a `kb/` page cites a source.** The unit is a paragraph, a list item, a table row or a code block: each carries
at least one Markdown footnote marker `[^1]`. Exempt: headings, the one-line summary under the title, the generated review banner,
units made only of links (navigation: a line such as "See [x](y)" has words of its own, so it is a statement), a list item that only introduces a list (a lead-in *paragraph* is not exempt: make it a heading, or cite it), and questions on `kb/open-questions.md`. One footnote covers its whole
unit, so keep units short, one claim per bullet or row. The definitions go in the `## Evidence` section at the bottom:

```markdown
[^1]: [pebble-api@2d462c2] src/orders/checkout.ts:4-9
[^2]: [ordering-design] L19-19 "An order that is not paid within 15 minutes is automatically cancelled"
[^3]: [kitchen-sync-2026-09-03] @00:00:10 "the display app used to crash during the Friday rush"
[^4]: [pebble-api-prs] #123 "Retry the card charge once on transient provider errors"
```

- **Code**: `[source-id@commit] path:first-last`, a path and line range in the repo at a commit. The commit must match the page's
  `verified_at.commit` or that source's snapshot commit in `sources/manifest.yaml` (on multi-repo pages, pick one `verified_at.commit`, usually the repo you re-checked last). The path must fall under that source's `paths` in the page frontmatter (so `check-stale` notices when it changes).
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

**4. Your own reasoning is not content.** By default (`grounding.inference: forbid` in `aik.config.yaml`) no statement in a page may be an inference, an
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

**7. Verification before you propose anything.** You are not allowed to be the checker of your own page. After writing or changing a page, run the `aik-verify` skill: it builds a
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

**11. A role-play asks; it never answers.** In `/aik-explore` you act as a curious newcomer in the person's role. What you generate there is questions. Answers still come only from the sources, cited (rules 2 to 4 and 9). A concern ("I would worry about X") is your reading of the system:
show it in chat, labelled "Worth confirming (my reading, not a fact about the team)", with the observation it rests on cited. Where two sources disagree it becomes a finding, where there is a gap it becomes a question on `kb/open-questions.md`, and it never becomes a statement in a page.
Speak as someone asking, never as a team member ("we", "our"), and never invent the person's background or opinions.

## Work artifacts: what you may write in `work/`

People own intent and decisions; you produce detail and check it. The point of every rule here is that a person's reading gets shorter and their decision clearer.
The stages, kinds, tiers and budgets are in `WORKING-AGREEMENT.md`; the kinds and their required sections are in the `lifecycle` block of `aik.config.yaml` (engine defaults if absent).
Create artifacts with `node scripts/work.mjs new <kind> <ID> --owner "Name"`, and check them with `node scripts/lint-work.mjs` (`lint-kb` runs it too).

- **Size.** `node scripts/work.mjs list` shows each artifact's words against its budget. An artifact has the sections its kind lists and stays near its word budget (about 300 words for an artifact a person owns, 600 for a brief). Budgets warn rather than block;
  go over only with a stated `budget_reason`. Do not add background, vision, risks or stakeholders sections nobody asked for. Link to the parent and to `kb/` pages; never repeat them.
- **Slimming a long original** (`/aik-shape`): the artifact sets `derived_from: <source id>` and **every line cites the original with a verbatim quote**, exactly as a `kb/` page does. Do not add a requirement, reword a rule into something stronger,
  or fill a gap. A point that is unclear or contradictory becomes an open question for the owner. Then run `node scripts/left-out.mjs`: it lists, mechanically, every block of the original the artifact does not cite, and a second agent checks that nothing
  that changes behaviour, scope or acceptance was dropped.
- **Briefs** (`/aik-brief`) are generated for the reader's role when someone picks the work up. "What exists today" is cited and linted exactly like a `kb/` page. "Proposed" is visibly your proposal: it is not fact, never flows into `kb/`, and the owner decides what is used.
  This is the only place in the repository where you may state something no source says, and only under that label.
- **Tiers** (small, medium, high) guide how much a change needs; they do not gate it. Propose a tier with the reasons from the sources (what changes, and which trigger in the working agreement it matches) and let a person confirm it. High calls for a design note.
- **Outcomes** (`outcome`) may cite only reports that have been ingested. With none, the result is an open question, never an estimate.
- **An approved artifact is not yours to edit.** `approval` is written only by `scripts/work.mjs approve`, run by the owner at a terminal. Never write or copy it, and never tell anyone an artifact is approved on their behalf.
  If an approved artifact needs to change, say what should change and why, and let the owner edit it and approve it again.
- **The owner is accountable for what you draft.** AI generated it; the human owner is accountable for understanding it, validating it, and being able to explain it. You draft and check. Never present your output as the owner's understanding, never answer or sign for the owner, and when they hand over something AI-assisted, point them to `/aik-own`.
- **An ownership note is the owner's, not yours.** `/aik-own` asks the owner two or three questions about what they hand over and `scripts/own.mjs record` writes their answers with the line each rests on. Never answer for the owner, never show the supported option before they answer, never compute or imply a score, and never write `signed` or run `scripts/own.mjs sign`: only a person at a terminal signs (`scripts/own.mjs sign`, or `scripts/work.mjs approve` in the same confirmation). A note shows what the owner answered, not that they understood it. `ownership/index.md` is generated: never edit it.
- **Raise a finding rather than fix quietly** whenever a skill meets a mismatch (see "Authority" above). Take each side's citation from `node scripts/cite.mjs`; a line number typed from memory is wrong often enough that the linter rejects it. `scripts/scope-check.mjs` and `scripts/lint-work.mjs` report some mismatches mechanically; the rest you notice by reading.
- A generated view (`left-out-<artifact>.md`, `findings/index.md`, `kb/doc-vs-code.md`, `ownership/index.md`) is never edited by hand: rerun its script.

## Evidence labels

The page's `evidence:` frontmatter field is `verified` or `documented-only` (and `inferred` only where the team allows it, see rule 4). It is checked against the citations (rule 5).

- **Verified** - every statement cites code, tests, config, or git history and pull requests.
- **Documented only** - at least one statement rests only on a document, ticket export or transcript. Say which.

## Page style

**Binding for every page, answer and document you write:** adopt the vocabulary, priorities and judgment of an experienced practitioner in the field the material evidences, and write what that practitioner would find natural and useful, as the documentation a person would have written before AI. Do not claim experience or supply facts the sources do not establish. Choose, do not template: decide what this page's reader needs first (a newcomer catching up, a member looking something up), then choose and order only the representations that answer it; overview, workflow and reference are common patterns, not required sections or order. Use the representation the field uses (an annotated source tree for code layout, with a purpose comment on every shown branch and a citation just before or after it; a flow for a process; a ledger or control matrix where the material is that). In derived prose, tables and diagrams omit fields, rows and sections nothing supports ("not found", "N/A" and "TBD" cells and empty sections are errors); keep explicit `unknown` and conflict status only in inventories, review metadata and `kb/open-questions.md`, and name a person to ask only when a source names one. Say an absence once, cited, only where a reader would otherwise assume the opposite. Keep process talk ("the cited lines say", "per AGENTS.md", "at commit X") out of the prose: provenance is the footnote. The full standard is `standards_dir/playbooks/knowledge-work/playbook.md`, section 12 (`aik resolve --json` gives `standards_dir`); `scripts/lint-kb.mjs` enforces the placeholder part. Rules 4 and 5 (every statement cited, no inference) win over style.

**Skim** pages (`layer: skim` or unset): readability in about five minutes. **Depth** reference pages (`layer: depth`, e.g. `templates/service-depth.md`): no reading-time cap; several diagrams allowed (each ≤12 nodes).

- Frontmatter first (schema: `.aik/schema/frontmatter.schema.json`; templates in `templates/`), then the title, then the generated one-line review status (do not write it; run `node scripts/sync-status.mjs`),
  then a one-line summary at the top of the body.
- Plain language. Link terms to `kb/glossary.md` on first use. Explain, do not list everything you found.
- Keep the body clean: footnote markers in the text, the definitions in an `## Evidence` section at the bottom.
- Use a table for comparisons and a diagram for structure.
- Skim: at most one Mermaid diagram per page, of a fixed type per page kind. Depth (`layer: depth`): multiple diagrams allowed; each still ≤12 nodes and of an allowed type for the page kind (`flowchart` / `sequenceDiagram` / `stateDiagram-v2` / `erDiagram`).
- Never copy secrets, credentials or personal data into the knowledge base. Say where they are configured
  (for example "the `API_KEY` environment variable, set in the deploy pipeline").

## Working rules

- **Never fabricate.** If you have not seen it, you cannot cite it, and if you cannot cite it, it does not go in a page.
- **Keep it fresh.** When you verify a page against a repo, set `verified_at` to today's date and the repo's current
  commit (`git rev-parse HEAD`), cite code at that commit, and list the `sources[].paths` the claims rest on: `scripts/check-stale.mjs` uses exactly those.
- **After editing `kb/` or `work/`**, run `node scripts/sync-status.mjs`, `node scripts/build-index.mjs` and `node scripts/lint-kb.mjs` and fix what they report.
  The linter checks citations and structure; it cannot tell you a citation supports its claim, that a source is right, or that a diagram renders.
- **Record changes.** Add a line under `## Unreleased` in `CHANGELOG.md` for every `kb/` page you add, change or retire. Work artifacts and findings do not go in it: they have their own records (`work/`, `findings/`).
- **Do not run anything that deploys, migrates a shared database or touches shared environments** while investigating.
  Running local build and test commands is fine and is how commands get verified.
- **Do not push or open pull requests** unless the user asks. Prepare the branch and tell them.
- **One writer at a time.** Before writing, check whether another agent is working in this workspace. Every script that writes (`ingest`, `findings`, `build-index`, `index`, `sync-status`, `sync-sources`, `explore`, `work`, `own`, `adapters`) takes `.aik/write.lock`, and a second writer is refused with "another aik command is writing to this workspace", naming the holder and when it started. A lock whose process is gone, or that is thirty minutes old, is taken over; one that is not is a real writer. That refusal is the signal: stop and tell the person, do not retry in a loop, and do not delete the lock yourself. Two agents writing at once overwrite each other's reliability marks and findings. Reading (`status`, `lint-kb`, `cite`, `findings list`, `doctor`) never takes it.
