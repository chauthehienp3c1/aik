---
title: <Flow name, e.g. "Placing an order">
summary: <One line: how X goes from A to B, and where it can fail.>
roles: [all]
kind: flow
sources:
  - repo: <source-id>
    paths: [<entry/point/>, <other/relevant/path/>]
verified_at: { date: YYYY-MM-DD, commit: <hex-commit-hash> }
evidence: verified            # verified only if every statement cites code or git history/PRs; otherwise documented-only
---

# <Flow name>

<!-- Optional starting point, not a schema: keep the sections your sources can fill, rename or reorder them to suit the field, and skip the rest. Leave out what the sources do not show: no "not found", "unknown" or "N/A" cells, no empty table, no heading with nothing under it (`lint-kb` rejects them), including Open questions when there are none. Standard: knowledge-work playbook, section 12. -->

> <The same one-line summary.>

<!-- A flow page traces one end-to-end path. Name the actors, then the steps, then what goes wrong.
     One sequenceDiagram, about a dozen participants and messages at most; split by sub-flow beyond that.
     Every participant and message must be named in a cited statement below; the review banner is generated (sync-status.mjs).
     Every paragraph, list item and table row ends with a footnote marker; definitions go in "Evidence". See templates/page.md. -->

## Who and what is involved

- <Actor or system, as the code or source names it.> [^1]

## The happy path

```mermaid
sequenceDiagram
  participant U as User
  participant API as API
  participant DB as Database
  U->>API: request
  API->>DB: read or write
  DB-->>API: result
  API-->>U: response
```

1. <Step, with the business rule at that step, as the code states it.> [^1]
2. <Next step.> [^2]

## Where it can fail

| Step | Failure | What happens |
|---|---|---|
| <step> | <failure the code handles or raises> | <what the cited code does> [^3] |

## Open questions

<Gaps, each as a question, also in [open-questions](../open-questions.md) with who to ask.>

## Evidence

[^1]: [<source-id>@<commit>] <path/to/file.ext>:<first>-<last>
[^2]: [<source-id>@<commit>] <path/to/file.ext>:<first>-<last>
[^3]: [<source-id>@<commit>] <path/to/file.ext>:<first>-<last>
