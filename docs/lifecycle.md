# The lifecycle: how a team works with AI around the knowledge base

v0.3.0 adds a way of working to the knowledge base, for any cross-functional team (product, design, engineering, QA, operations, data). It rests on one idea:
**people own intent and decisions; agents produce detail and check it.** The test of every rule below is that a person's reading gets shorter and their decision clearer.

The one-page version, which every workspace carries and agents read, is [`WORKING-AGREEMENT.md`](../engine/WORKING-AGREEMENT.md). This page is the reference: what exists, how to change it, and, as plainly as possible, what each check does **not** cover.

## The problem it answers

AI-written requirements, epics, features and stories tend to be long, repetitive and padded, with the one rule that matters buried in the middle. People stop reading them, nobody is sure of the scope, and the documents drift away from what is built.
So: keep the artifacts a person owns to about one screen and say what must change and what is out of scope; let an agent generate the detail when someone picks the work up; compare what was built with what was intended; and when a document and the code disagree, **file it, let a person decide, and never let an agent quietly pick a side.**

## Stages and artifact kinds (the defaults)

| Stage | Kind | File | Parents | What it holds |
|---|---|---|---|---|
| Discover | `opportunity` | `work/<ID>/opportunity.md` | none | Problem, who is affected, open questions |
| Define | `epic` | `epic.md` | opportunity | Objective, in scope, out of scope, open questions |
| Define | `feature`, `story` | `feature.md`, `story.md` | epic / feature / opportunity | Objective, in scope, out of scope, **numbered acceptance criteria**, open questions; a tier |
| Design | `design-note` | `design-note.md` | feature, story | Context, decision, consequences, open questions (required for the high tier) |
| Build, Verify | `brief` | `brief-<role>.md` | story, feature | Written for the reader's role, generated: goal, what exists today (cited), **proposed** (labelled), scope, open questions |
| Verify | `check` | `check.md` | story, feature | One verdict per acceptance criterion with cited evidence, scope of the change, open questions |
| Release | `release-note` | `release-note.md` | story, feature, epic | What changed, not included, open questions |
| Learn | `outcome` | `outcome.md` | story, feature, epic, opportunity | Expected, result (only from an ingested report), open questions |

Every artifact has front matter with `title`, `kind`, `owner` (a person), `origin` (where the idea came from) and optionally `parent`, `derived_from`, `tier`, `paths`. Templates are in `templates/work/`. Create one with `node scripts/work.mjs new <kind> <ID> --owner "Name"`.
Other files in a work folder (diagrams, exports) are the team's own and are left alone.

Beside the artifacts, **findings** (`findings/F-0001.md`, ...) record mismatches: what was expected, what was observed, both cited, and, once a person has decided, the decision.
`findings/index.md` and `kb/doc-vs-code.md` are generated views of them.

## Changing the lifecycle: it is configuration

Everything above is a default. A team changes it in the `lifecycle` block of `aik.config.yaml` (the migration and the template ship the block commented out); no script is edited. Settings merge per kind and per field.

```yaml
lifecycle:
  budgets:
    human_words: 250            # default 300
  kinds:
    epic:
      enabled: false            # switch a kind off: lint-work then reports any file of that kind
    story:
      sections: [Objective, In scope, Out of scope, Acceptance criteria, Risks, Open questions]
    experiment:                 # a new kind: needs a stage and its sections, plus templates/work/experiment.md
      stage: discover
      owner_role: ba-product
      parents: [opportunity]
      sections: [Hypothesis, Measure, Open questions]
```

A new kind needs a template at `templates/work/<kind>.md` (engine upgrades never remove it; it is not an engine file). Settings per kind:

| Setting | Meaning |
|---|---|
| `enabled` | `false` switches the kind off |
| `stage` | which stage it belongs to (a name from `stages`) |
| `owner_role` | the role that owns it; free text, not checked against anything |
| `parents` | kinds it may hang under; `[]` means no parent |
| `budget` | `human` (default 300 words), `brief` (default 600), or a number |
| `sections` | the required `##` sections |
| `criteria` | the `Acceptance criteria` section must be a numbered list |
| `tiered` | expects a tier; a high tier expects the kinds in `tiers.high_requires` |
| `generated`, `per_role` | agent-produced; per-role files are named `<kind>-<role>.md` |
| `grounding` | `none`, `sections` (only `cited_sections` need citations) or `all` |
| `cited_sections`, `proposal_sections`, `uncited_sections` | which sections are cited facts, labelled agent proposals, or free text |
| `covers_criteria`, `evidence_section` | a check's criteria section, an outcome's result section |

`stages`, `tiers` (`high_triggers`, `high_requires`) and `budgets` can be overridden the same way. A mistake in the block is reported by `lint-work` as `lifecycle-config`, with the setting named.

## Tiers and budgets guide; they do not gate

- **Tiers** (small, medium, high): the agent proposes one with reasons and a person confirms it, by approving the artifact. High is when the change alters a contract, schema or event others consume; migrates data; moves money; depends on ordering or idempotency; changes authentication or authorization; or changes a core user journey. High calls for a design note by a person. A missing design note is a warning, not a block.
- **Budgets** are warnings. Over budget without a `budget_reason` in the front matter is `over-budget`; give a reason and it goes quiet. Words are counted in statements and list items, not in headings, the status banner, comments or footnotes.

## Slimming a long original (`/aik-shape`) and what it guarantees

The original is ingested as a source. The slim artifact sets `derived_from: <source id>`, and **every line of it cites the original with a verbatim quote**, like a knowledge-base page. `Out of scope` holds only what the original says; if it says nothing the section says exactly `Not stated in the original.`.
Then three separate things look at what was cut:

1. **`left-out.mjs` (a script, no model).** Splits the original into blocks, marks those the artifact cites, and lists every other block in `work/<ID>/left-out-<artifact>.md`, sorted into: blocks with an obligation word, limit or number; blocks that largely repeat cited wording; everything else. The owner reads it before approving.
2. **A completeness check (`/aik-verify`, a second agent).** Judges every uncited block as `covered`, `not relevant` or `missing`; "when unsure, missing". A `missing` block prevents the stamp.
3. **The owner's approval.**

What this catches: a requirement that was dropped from a cited document, and a line the artifact invented (it has no quote to cite). What it **cannot** catch: a rule that is implied but never written down; a wrong requirement faithfully carried; a dropped block the script sorted as "other" and both the second agent and the owner waved through; a quote that is verbatim but means something else in context (the claims check by the second agent looks at that, and is fallible).
Note that a block the artifact cites is counted as covered even if the artifact uses only part of it.

## Findings: how a team is told about a mismatch

`/aik-shape`, `/aik-brief`, `/aik-check`, `/aik-refresh`, `/aik-ask`, `/aik-onboard` and `/aik-reconcile` file a finding when they meet a mismatch instead of editing something or choosing a side. A finding needs a cited **expected** side and a cited **observed** side; a gap with only one side is an open question. It has no severity and no confidence, on purpose.
`status` is `open` or `decided`. Only `node scripts/findings.mjs decide F-0001 --resolution ...` at a terminal records a decision (`document-is-wrong`, `code-is-wrong`, `intentional`, `not-a-mismatch`); it asks you to type the finding's id, and the record carries a hash of the finding, so editing the finding afterwards shows the decision as out of date (`decision-outdated`).
Open findings appear in the weekly freshness job and in `check-stale` output. They are counted, not blocking.

## Ownership notes: the owner can explain what they hand over

The principle behind it: AI generated it; the human owner is accountable for understanding it, validating it, and being able to explain it.

AI drafts most of an epic, feature, story, PRP, design note or pull request, so "approved" can mean "I read it" or "I pressed the button". An ownership note is the owner's answers to two or three questions about the material, each answer tied to a line of it. The owner types `/aik-own` in Cursor chat; the skill asks one card of multiple-choice questions (wrong options come from the material itself, and every question has "Not sure") and one question in the owner's own words, compares the answers with the quoted lines, and records the note. The owner then signs it at a terminal.

| Target | What you type after `/aik-own` | Where the note is |
|---|---|---|
| A work artifact | `work/PEB-42/story.md`, or the file path | `ownership/work/PEB-42/story.md` in the workspace |
| A file in a registered repo (a squad's `sdlc/epics/E-12/features/F-3/prp.md`), at any depth | the file path, or its GitHub file URL | the repo's own `ownership/` (same pull request as the document) or the workspace, as each person chose once with `aik own place` |
| A document ingested without a repo behind it | `source:<id>`, or the URL it was ingested from | `ownership/source/<id>.md` in the workspace |
| A code pull request | `pr:<source-id>#<number>`, or its GitHub URL | `ownership/pr/<source-id>/<number>.md` in the workspace; `aik own show <target> --paste` prints a block for the pull request description |
| The change on a branch | the folder of a registered repo that is on a feature branch | placed like a repo file, under `ownership/change/` |
| A folder | its path | one note per document (the owner picks one, or "all"); at most 20 are listed |

- **Answers, not scores.** A note records each answer, the quoted line it rests on and an outcome (`matches`, `re-read and agreed`, `disputed`, `not sure`, `answered`). The script works the outcome out from the answer; the agent cannot record a match that is not one. There is no score, no pass mark and no per-person total. When an answer differs, the owner says whether they misread it or the artifact is wrong or unclear; the second becomes an edit by the owner, an open question or a finding.
- **A person signs.** `aik own sign <target>` (or `aik work approve`, which signs a current unsigned note in the same confirmation) needs a real terminal and the owner's name, and records a hash of the note's text, so a later edit shows as `ownership-signature-invalid`.
- **It warns and never blocks.** `lint-work` warns about a missing note where one is expected, an unsigned note, and an outdated one. Only a malformed note, a note about something that no longer exists, a hand-forged signature or a stale `ownership/index.md` is an error. A note goes out of date only when a line it quotes disappears from the material, so fixing a typo elsewhere does not ask the owner again. Pull request and branch notes are snapshots at a commit and never go out of date.
- **The index.** `ownership/index.md` is generated (`aik own index`): one row per note, grouped by repo and folder, and a list of the topics people answered "not sure" or disputed, grouped by kind of artifact, so unclear documents and prompts get fixed. The part about notes kept in other repos is read from the clones on the machine that generated it, so `lint-work` checks only the rest; a repo with no clone on a machine is listed as "not scanned on this machine". Such repos do not run aik's lint, so their notes' problems (a forged signature, a moved target, an outdated quote) show in the index's State column instead.
- **Only registered material, no network.** A file must be in a repo registered with `aik ingest repo`, or in `work/`; a URL is matched to a clone or an ingested source, and aik never fetches a page or a branch for `/aik-own`. A note for a page that was not ingested needs `/aik-ingest` first. Nothing is ever written to GitHub, and nothing is committed or pushed in another repo.
- **Reviewers** see the note in the same pull request as the document, and one sentence in the artifact's status banner. `/aik-own review <target>` shows the note and the quoted lines and suggests follow-up questions to ask the owner in person; it writes nothing.

The block is optional; these are the defaults (all comments in `aik.config.yaml`, uncomment to change):

```yaml
ownership:
  mode: suggest          # off | suggest (a note is expected for expect_tiers) | expect (for every approved person-owned artifact)
  questions: 3           # 2 to 5
  expect_tiers: [high]
  place_default: ask     # ask | repo | workspace: where notes for a file of another repo go
```

A personal choice in `.aik/local.yaml` (written by `aik own place`, git-ignored) wins over `place_default`. `aik own due` lists the artifacts you own whose note is missing, unsigned or outdated.

A note cannot prove understanding: an owner can ask a model for the answers. The deterrent is the signature, the quoted line next to each answer, and a reviewer who asks one follow-up question in person.

## Authority: who decides what

| Question | Authority |
|---|---|
| What is the problem? | Users and data (ingested reports, recordings), not a document's opinion |
| What was intended? | The approved artifact |
| What exists today? | The code |
| Was it done as intended? | The comparison; a difference is a finding |

This replaces "the code wins". The code is the evidence for what exists; it is not an answer to whether it should.

## What each check does and does not cover

| Check | What it checks | What it does not check |
|---|---|---|
| `lint-work` (script, runs in `lint-kb` and in pull-request CI) | Front matter against the schema; kind, file name and role agree; required sections present; word budget; parent exists, has an allowed kind, no cycle; acceptance criteria numbered; slim artifacts: every line cites its original, every citation resolves and quotes verbatim; "Proposed" is labelled; a check has one verdict per criterion in order and cites evidence for each "met"; findings: both sides cited, id and file name agree, generated views match; approvals, checks and review banners match the text they were given for; secrets; links stay inside the workspace | That an objective is clear, a criterion is testable, a requirement is right or complete, or that a cited line *supports* a statement |
| Repeat check (`repeats-parent`, `repeats-kb`) | Sentences copied from the parent or from a linked knowledge-base page | Paraphrased repetition; that a repeat is wrong |
| `left-out.mjs` | Which blocks of the original the artifact does not cite, and which of those look like a rule, limit or number | Which blocks matter. "Looks like a rule" is a word and number pattern. |
| Completeness check (second agent) | A fallible reader's judgement that nothing material is missing from a slim artifact | Anything outside the original; anything it is wrong about |
| Claims check (`/aik-verify`) | A fallible second reader's judgement that each cited line supports its statement | That the source is right |
| `scope-check.mjs` | Changed files outside a brief's declared `paths`; declared paths nothing touched; `kb/` pages resting on touched files | Whether an out-of-scope file matters; whether a change is correct |
| `/aik-check` | A cited verdict per criterion, from reading the change and its tests | It does not run the code or the tests unless it says it did; "met" means the cited lines show it, not that it works |
| Approval (`work.mjs approve`, a person at a terminal) | Records who approved which text, with a hash | Nothing about whether the artifact is right: the person stands behind it |
| Ownership note (`own.mjs record`, signed by a person at a terminal; `lint-work` warns) | That each quote is word for word in the material, that outcomes follow from the answers, that the signature matches the note's text, that a quoted line is still there, that the index is current | That the owner understood the material, that they answered without help, or that the answers are right: it records what they answered |

Things nothing here checks: whether the original documents were right; whether a person reviewed carefully; anything that exists only in people's heads (those become open questions); whether a decision recorded in a finding was the right one.

## What agents may not do

Never write or edit `approval`, `verification`, `completeness_check`, `decision` or a status banner; never run `work.mjs approve`, `findings.mjs decide` or `own.mjs sign`; never write or edit `signed` in an ownership note or answer for an owner; never edit an approved artifact (say what should change and let the owner edit and re-approve it); never copy a brief's proposals into `kb/` (`lint-kb` rejects a link from a `kb/` page to a section marked as proposals); never state an outcome that no ingested report shows.

## Security notes for the new scripts

Work item ids and artifact kinds are validated so they cannot name a path outside `work/`; findings are created exclusively (never overwrite). `scope-check` runs `gh` and `git` with argument arrays only, validates the repository, range and numbers it is given, and uses read-only calls (`gh pr view`, `git diff --name-only`); it never comments on, approves or merges a pull request. Nothing in an artifact is copied from outside the sources the team registered, and `lint-work` flags secret-shaped strings.

`own.mjs` validates every id, path, branch, commit and URL it is given (letters, digits and a few separators; no `..`; https only), writes only `.md` files under `ownership/` through the same path guard as every other writer (a symlink that leaves the clone is refused), and runs `git` with argument arrays only (a commit is passed as a validated hash, a path after `<commit>:`). It makes no network call and never writes to a pull request.

## How the new skills were tested

Each of the four skills was run once by a separate `claude-sonnet-5-5-high` agent, given the skill and the material but not what had been planted, on a throwaway copy of the demo workspace. This shows the skills can be followed; it is four runs, not evidence of reliability.

| Skill | Material | Result |
|---|---|---|
| `aik-shape` | the 696-word AI-style PRD | slim feature of 226 words; the buried rule (no texts 22:00-07:00, held until 07:00, sent exactly once) survived with verbatim citations; the PRD-says-no-notification-exists vs code contradiction was filed as a finding; nothing invented in the artifact's statements; within budget |
| `aik-brief` | a story whose status name differs from the code | developer brief of 451 words, proposals labelled "Proposed", facts cited; the mismatch was filed as a finding, neither side chosen |
| `aik-check` | a change that touched an out-of-scope file | no criterion marked met (3 partly met, 1 no evidence); the out-of-scope file and a comment that did not match the code were filed as a finding; the check noticed the new code referenced names the clone did not define |
| `aik-reconcile` | a kb page out of date against the code | run 1 filed the stale page as a finding, and reported that `AGENTS.md` ("the code decides what a page of what exists today says") and the skill disagreed. Fixed: such pages are now listed as refresh candidates for `aik-refresh`, and findings are for two statements of intent or fact that disagree. Run 2 (fresh agent) listed the stale page as a refresh candidate, filed nothing, edited nothing, and re-verified the four open findings against the code |

Other generic fixes after the runs: `work.mjs list` shows words against budget; work artifacts and findings do not go in `CHANGELOG.md`; the shape skill says a conflict between any two sources is a finding when both sides can be cited, and to say each thing once; the brief skill says to include only what the role needs; the check skill says to run `scope-check` per brief when several differ.

Not exercised by any agent: the completeness check (`aik-verify` on a slim artifact), the claims check on work artifacts, and the other four older skills on work items.

## Not built

Publishing artifacts to Confluence or an issue tracker; importing work items from a tracker (ingest an export instead); a status board; notifications; any check that a requirement is correct. Findings have no owner assignment or due date by design: a person closes them, and the weekly job lists the open ones.
