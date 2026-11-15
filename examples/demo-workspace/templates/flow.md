---
title: <Flow name, e.g. "Placing an order">
summary: <One line: how X goes from A to B, and where it can fail.>
roles: [developer, ba-product, qa]
kind: flow
sources:
  - repo: <source-id>
    paths: [<entry/point/>, <other/relevant/path/>]
verified_at: { date: YYYY-MM-DD, commit: <hex-commit-hash> }
evidence: verified
---

# <Flow name>

> <The same one-line summary.>

<!-- A flow page traces one end-to-end path. Name the actors, then the steps, then what goes wrong.
     One sequenceDiagram, about a dozen participants and messages at most; split by sub-flow beyond that. -->

## Who and what is involved

<Plain-language list of actors and systems. Link terms to the glossary.>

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

<A numbered walkthrough of the same steps, in words, with the business rule at each step.>

## Where it can fail

| Step | Failure | What happens | Evidence |
|---|---|---|---|
| ... | ... | ... | Verified |

## Open questions

<Gaps, each also in [open-questions](../open-questions.md) with who to ask.>

## Evidence

- **Verified** - <step N>: `<path/to/file.ext>` (<function>)
- **Documented only** - <claim>: <doc>
- **Inferred** - <claim>, because <evidence>
