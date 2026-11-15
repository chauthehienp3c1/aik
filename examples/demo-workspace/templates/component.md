---
title: <Component name, e.g. "Order service">
summary: <One line: what this component is responsible for, and what depends on it.>
roles: [developer, tech-lead]
kind: component
sources:
  - repo: <source-id>
    paths: [<component/path/>]
verified_at: { date: YYYY-MM-DD, commit: <hex-commit-hash> }
evidence: verified
---

# <Component name>

> <The same one-line summary.>

<!-- Describe one component: its job, boundaries, what it talks to, how to run it, who owns it.
     One flowchart showing the component and its direct neighbours (about a dozen nodes at most). -->

## What it is responsible for

<Two or three sentences. What it owns, and what it deliberately does not.>

## How it connects

```mermaid
flowchart LR
  Caller[Caller] --> This[This component]
  This --> Store[(Datastore)]
  This --> Other[Other service]
```

| Neighbour | Direction | How (HTTP, queue, shared table, ...) | Evidence |
|---|---|---|---|
| ... | in / out | ... | Verified |

## Run it and test it

<Commands as they actually work (mark which you ran). Never include credentials: say where they are configured.>

## Who to ask

<From commit and review history: names and what they know. Say this is from history.>

## Open questions

<Gaps, each also in [open-questions](../open-questions.md).>

## Evidence

- **Verified** - <what you saw>: `<path>`
- **Documented only** - <claim>: <doc>
- **Inferred** - <claim>, because <evidence>
