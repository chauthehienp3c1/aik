---
title: <Decision as a short statement, e.g. "Kitchen tickets go through a queue">
summary: <One line: what was decided and why, and whether that is recorded or inferred.>
roles: [tech-lead, developer]
kind: decision
sources:
  - repo: <source-id>
    paths: [<where the decision shows up in code>]
verified_at: { date: YYYY-MM-DD, commit: <hex-commit-hash> }
evidence: inferred            # recorded in a decision record/PR -> documented-only or verified; reasoned from code and history -> inferred
---

# <Decision>

> <The same one-line summary.>

<!-- One page per decision. The most important line is the status: was this decision written down by the team (recorded),
     or are you reconstructing it from code and history (inferred)? A reconstructed rationale is a hypothesis: say so,
     and put the confirming question on the open-questions list with a person to ask. -->

**Status:** <Recorded in <where> | Inferred from <evidence>>

## What was decided

<One paragraph, in plain language.>

## Why

<The reasons, as recorded, or as inferred (with the reasoning).>

## Alternatives that were (or could have been) considered

| Alternative | Why not (recorded or inferred) |
|---|---|
| ... | ... |

## What it means today

<Consequences visible in the code and the team's work. Link to the component and flow pages it shapes.>

## Who to ask

<Who made or reviewed the change, from history. If the rationale is inferred, name the person to confirm it with.>

## Evidence

- **Verified** - <where the decision shows up in code>: `<path>`
- **Documented only** - <the record, if any>: <ADR / PR / doc>
- **Inferred** - <the rationale>, because <evidence>
