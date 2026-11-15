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
| Build, Verify | `brief` | `brief-<role>.md` | story, feature | Per role, generated: goal, what exists today (cited), **proposed** (labelled), scope, open questions |
| Verify | `check` | `check.md` | story, feature | One verdict per acceptance criterion with cited evidence, scope of the change, open questions |
| Release | `release-note` | `release-note.md` | story, feature, epic | What changed, not included, open questions |
| Learn | `outcome` | `outcome.md` | story, feature, epic, opportunity | Expected, result (only from an ingested report), open questions |

Every artifact has front matter with `title`, `kind`, `owner` (a person), `origin` (where the idea came from) and optionally `parent`, `derived_from`, `tier`, `paths`. Templates are in `templates/work/`. Create one with `node scripts/work.mjs new <kind> <ID> --owner "Name"`.
Other files in a work folder (diagrams, exports) are the team's own and are left alone.

Beside the artifacts, **findings** (`findings/F-0001.md`, ...) record mismatches: what was expected, what was observed, both cited, and, once a person has decided, the decision.
`findings/index.md` and `kb/doc-vs-code.md` are generated views of them.

## Changing the lifecycle: it is configuration

Everything above is a default. A team changes it in the `lifecycle` block of `atlas.config.yaml` (the migration and the template ship the block commented out); no script is edited. Settings merge per kind and per field.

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
| `owner_role` | the role that owns it; checked against `roles` when you set it |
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

## Slimming a long original (`/atlas-shape`) and what it guarantees

The original is ingested as a source. The slim artifact sets `derived_from: <source id>`, and **every line of it cites the original with a verbatim quote**, like a knowledge-base page. `Out of scope` holds only what the original says; if it says nothing the section says exactly `Not stated in the original.`.
Then three separate things look at what was cut:

1. **`left-out.mjs` (a script, no model).** Splits the original into blocks, marks those the artifact cites, and lists every other block in `work/<ID>/left-out-<artifact>.md`, sorted into: blocks with an obligation word, limit or number; blocks that largely repeat cited wording; everything else. The owner reads it before approving.
2. **A completeness check (`/atlas-verify`, a second agent).** Judges every uncited block as `covered`, `not relevant` or `missing`; "when unsure, missing". A `missing` block prevents the stamp.
3. **The owner's approval.**

What this catches: a requirement that was dropped from a cited document, and a line the artifact invented (it has no quote to cite). What it **cannot** catch: a rule that is implied but never written down; a wrong requirement faithfully carried; a dropped block the script sorted as "other" and both the second agent and the owner waved through; a quote that is verbatim but means something else in context (the claims check by the second agent looks at that, and is fallible).
Note that a block the artifact cites is counted as covered even if the artifact uses only part of it.

## Findings: how a team is told about a mismatch

`/atlas-shape`, `/atlas-brief`, `/atlas-check`, `/atlas-refresh`, `/atlas-ask`, `/atlas-onboard` and `/atlas-reconcile` file a finding when they meet a mismatch instead of editing something or choosing a side. A finding needs a cited **expected** side and a cited **observed** side; a gap with only one side is an open question. It has no severity and no confidence, on purpose.
`status` is `open` or `decided`. Only `node scripts/findings.mjs decide F-0001 --resolution ...` at a terminal records a decision (`document-is-wrong`, `code-is-wrong`, `intentional`, `not-a-mismatch`); it asks you to type the finding's id, and the record carries a hash of the finding, so editing the finding afterwards shows the decision as out of date (`decision-outdated`).
Open findings appear in the weekly freshness job and in `check-stale` output. They are counted, not blocking.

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
| Claims check (`/atlas-verify`) | A fallible second reader's judgement that each cited line supports its statement | That the source is right |
| `scope-check.mjs` | Changed files outside a brief's declared `paths`; declared paths nothing touched; `kb/` pages resting on touched files | Whether an out-of-scope file matters; whether a change is correct |
| `/atlas-check` | A cited verdict per criterion, from reading the change and its tests | It does not run the code or the tests unless it says it did; "met" means the cited lines show it, not that it works |
| Approval (`work.mjs approve`, a person at a terminal) | Records who approved which text, with a hash | Nothing about whether the artifact is right: the person stands behind it |

Things nothing here checks: whether the original documents were right; whether a person reviewed carefully; anything that exists only in people's heads (those become open questions); whether a decision recorded in a finding was the right one.

## What agents may not do

Never write or edit `approval`, `verification`, `completeness_check`, `decision` or a status banner; never run `work.mjs approve` or `findings.mjs decide`; never edit an approved artifact (say what should change and let the owner edit and re-approve it); never copy a brief's proposals into `kb/` (`lint-kb` rejects a link from a `kb/` page to a section marked as proposals); never state an outcome that no ingested report shows.

## Security notes for the new scripts

Work item ids and artifact kinds are validated so they cannot name a path outside `work/`; findings are created exclusively (never overwrite). `scope-check` runs `gh` and `git` with argument arrays only, validates the repository, range and numbers it is given, and uses read-only calls (`gh pr view`, `git diff --name-only`); it never comments on, approves or merges a pull request. Nothing in an artifact is copied from outside the sources the team registered, and `lint-work` flags secret-shaped strings.

## How the new skills were tested

Each of the four skills was run once by a separate `claude-sonnet-5-5-high` agent, given the skill and the material but not what had been planted, on a throwaway copy of the demo workspace. This shows the skills can be followed; it is four runs, not evidence of reliability.

| Skill | Material | Result |
|---|---|---|
| `atlas-shape` | the 696-word AI-style PRD | slim feature of 226 words; the buried rule (no texts 22:00-07:00, held until 07:00, sent exactly once) survived with verbatim citations; the PRD-says-no-notification-exists vs code contradiction was filed as a finding; nothing invented in the artifact's statements; within budget |
| `atlas-brief` | a story whose status name differs from the code | developer brief of 451 words, proposals labelled "Proposed", facts cited; the mismatch was filed as a finding, neither side chosen |
| `atlas-check` | a change that touched an out-of-scope file | no criterion marked met (3 partly met, 1 no evidence); the out-of-scope file and a comment that did not match the code were filed as a finding; the check noticed the new code referenced names the clone did not define |
| `atlas-reconcile` | a kb page out of date against the code | run 1 filed the stale page as a finding, and reported that `AGENTS.md` ("the code decides what a page of what exists today says") and the skill disagreed. Fixed: such pages are now listed as refresh candidates for `atlas-refresh`, and findings are for two statements of intent or fact that disagree. Run 2 (fresh agent) listed the stale page as a refresh candidate, filed nothing, edited nothing, and re-verified the four open findings against the code |

Other generic fixes after the runs: `work.mjs list` shows words against budget; work artifacts and findings do not go in `CHANGELOG.md`; the shape skill says a conflict between any two sources is a finding when both sides can be cited, and to say each thing once; the brief skill says to include only what the role needs; the check skill says to run `scope-check` per brief when several differ.

Not exercised by any agent: the completeness check (`atlas-verify` on a slim artifact), the claims check on work artifacts, and the other four older skills on work items.

## Not built

Publishing artifacts to Confluence or an issue tracker; importing work items from a tracker (ingest an export instead); a status board; notifications; any check that a requirement is correct. Findings have no owner assignment or due date by design: a person closes them, and the weekly job lists the open ones.
