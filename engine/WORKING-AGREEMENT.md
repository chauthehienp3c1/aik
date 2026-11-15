<!-- ENGINE-MANAGED by aik. Do not edit: `aik upgrade` replaces this file (edits are backed up to .aik/backup/).
     To change stages, kinds, tiers or budgets, edit the `lifecycle` block of aik.config.yaml instead. -->
# Working agreement

People own intent and decisions. Agents produce detail and check it. The test of everything below: **a person's reading gets shorter and their decision clearer.**

## Principles

1. **Say less.** One screen per artifact a person owns. Detail is generated when someone picks the work up, not written in advance.
2. **Every line earns its place.** An artifact states what must change and what is out of scope. Background, vision and boilerplate stay in the original.
3. **Nothing new is invented.** When an agent shortens or summarises, each line cites the original, word for word. Unclear points become open questions for the owner.
4. **Mismatches are findings.** When the code, an approved artifact, its parent, or two documents disagree, someone raises a finding with both sides cited. Nobody quietly picks a side.
5. **People decide.** Only a person approves an artifact, confirms a tier, or closes a finding. Agents draft, check and flag.
6. **Check against what exists.** Before work is called done, it is compared with the story, its brief and the code, and the result is written down.
7. **The owner can explain it.** AI generated it; the human owner is accountable for understanding it, validating it, and being able to explain it. Whoever hands over an artifact, a document or a pull request answers a few questions about it in their own words and choices, each tied to a line of the material, and signs the note at a terminal (`/aik-own`). It records answers, not scores, and it asks for a note without ever blocking the work.

## Stages

| Stage | Artifact | Owner | Agents do |
|---|---|---|---|
| Discover | `opportunity` | product / business | gather and cite evidence; slim long inputs |
| Define | `epic`, `feature`, `story` | product / business | slim and gate: clear objective, explicit scope, checkable criteria |
| Design | `design-note` (high tier only) | tech lead / designer | draft options from cited sources |
| Build | `brief` (per role, generated) | whoever picks the work up | generate the detail the role needs; labelled proposals |
| Verify | `check` (generated) | QA / reviewer | compare change with story and brief; list unevidenced criteria |
| Release | `release-note` (generated) | product | compare the note with what merged |
| Learn | `outcome` | product | cite only ingested reports; otherwise ask |

Then back to Discover. Teams add, rename or switch off kinds in the `lifecycle` block of `aik.config.yaml`.

## Tiers: how much a change needs

Small, medium or high. The agent proposes a tier with reasons; a person confirms. **High** when the work changes a contract, schema or event others consume; migrates data; moves money; depends on ordering or idempotency; changes authentication or authorization; or changes a core user journey. High calls for a design note. Tiers guide; they never block.

## Budgets

About **300 words** for an artifact a person owns, **600** for a brief or design note. Going over is allowed with a stated reason in the artifact (`budget_reason`). Over budget without one is a warning.

## Who decides what

| Question | Authority |
|---|---|
| What is the problem? | Users and data (ingested reports, recordings), not a document's opinion |
| What was intended? | The approved artifact |
| What exists today? | The code |
| Was it done as intended? | The comparison; a difference is a finding |

## Checks that run

Scripts check structure, size, repetition, citations and scope. A second agent checks that cited text supports each line and that nothing material was dropped from an original. **None of this proves a requirement is right or complete**; the owner's approval does the one thing a script cannot, which is to stand behind it.
