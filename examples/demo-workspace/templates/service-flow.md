---
title: <Flow name, e.g. "order-service — place order">
summary: <One line: what request enters, what leaves, and which neighbour is called.>
roles: [all]
kind: flow
sources:
  - repo: <source-id>
    paths: [<service/root/>, <paths/for/this/flow/>]
verified_at: { date: YYYY-MM-DD, commit: <hex-commit-hash> }
evidence: documented-only            # verified only after /aik-verify; until then documented-only
---

# <Flow name>

<!-- Optional starting point, not a schema: keep the sections your sources can fill, rename or reorder them to suit the field, and skip the rest. Leave out what the sources do not show: no "not found", "unknown" or "N/A" cells, no empty table, no heading with nothing under it (`lint-kb` rejects them), including Open questions when there are none. Standard: knowledge-work playbook, section 12. -->

> <The same one-line summary.>

<!-- Main request path for one service. Write kb/flows/<repo>-<flow>.md from this template.
     One sequenceDiagram; about a dozen participants and messages at most.
     "Follow one request" table: Step | What | Sample | Evidence — one row per message that matters.
     Label each JSON/YAML sample **real** or **derived from the class, not observed** above the fence.
     Every statement ends with a footnote; definitions go in Evidence. See templates/flow.md and service.md. -->

## Follow one request

```mermaid
sequenceDiagram
  participant Caller
  participant This as <Service>
  participant Down as <Downstream>
  Caller->>This: <request>
  This->>Down: <call>
  Down-->>This: <response>
  This-->>Caller: <response>
```

| Step | What | Sample | Evidence |
|---|---|---|---|
| <1> | <what happens, cited> | see below | [^1] |

Sample (**real**):

```json
{}
```

## Open questions

<Gaps and unresolved facts as questions, also on [open-questions](../open-questions.md).>

## Evidence

[^1]: [<source-id>@<commit>] <path>:<first>-<last>
[^2]: [<source-id>@<commit>] <path>:<first>-<last>