---
title: <Decision as a short statement, e.g. "Kitchen tickets go through a queue">
summary: <One line: what was decided, and where it is recorded.>
roles: [all]
kind: decision
sources:
  - repo: <source-id>
    paths: [<where the decision shows up in code>]
  # - transcript: <source-id>       # or markdown / github-pr: wherever the decision or its reason is recorded
verified_at: { date: YYYY-MM-DD, commit: <hex-commit-hash> }
evidence: documented-only     # documented-only when the reason comes from a doc, PR or transcript; verified only if every statement cites code or git history/PRs
---

# <Decision>

<!-- Optional starting point, not a schema: keep the sections your sources can fill, rename or reorder them to suit the field, and skip the rest. Leave out what the sources do not show: no "not found", "unknown" or "N/A" cells, no empty table, no heading with nothing under it (`lint-kb` rejects them), including Open questions when there are none. Standard: knowledge-work playbook, section 12. -->

> <The same one-line summary.>

<!-- One page per decision. State only what the sources record: what the code shows (cited to code), and what a record says about WHY
     (cited to the doc, PR or transcript with a verbatim quote, attributed: "In the 3 Sep sync, Ada said ..."). If no source records the reason,
     do NOT reconstruct one. Leave the "Why, as recorded" section out, and put the question on open-questions.md with a person to ask.
     This template has no "inferred" status: reasoning from code and history belongs in a question, not in the page (see AGENTS.md rule 4).
     Every paragraph, list item and table row ends with a footnote marker; definitions go in "Evidence". See templates/page.md. -->

## What was decided

<One paragraph, in plain language, of what the code shows.> [^1]

## Why, as recorded

<The reason as a source states it, attributed and cited, with the quote in the footnote. If no source states it, omit this section.> [^2]

## Alternatives the record mentions

| Alternative | What the record says about it |
|---|---|
| <only alternatives named in a source> | <as the source states it> [^2] |

## What it means today

- <A consequence visible in the code, as the cited lines show.> [^1]

## Who to ask

<Who wrote the change (from the commit list) or who stated the reason (the speaker or author). Cited.> [^3]

## Open questions

<The confirming question, also in [open-questions](../open-questions.md) with the person to ask.>

## Evidence

[^1]: [<source-id>@<commit>] <path/to/file.ext>:<first>-<last>
[^2]: [<source-id>] @<HH:MM:SS> "<verbatim quote of what was said>"
[^3]: [<source-id>] L<first>-<last> "<verbatim line from the commit list>"
