---
title: <Component name, e.g. "Order service">
summary: <One line: what this component is responsible for, and what depends on it.>
roles: [all]
kind: component
sources:
  - repo: <source-id>
    paths: [<component/path/>]
verified_at: { date: YYYY-MM-DD, commit: <hex-commit-hash> }
evidence: verified            # verified only if every statement cites code or git history/PRs; otherwise documented-only
---

# <Component name>

<!-- Optional starting point, not a schema: keep the sections your sources can fill, rename or reorder them to suit the field, and skip the rest. Leave out what the sources do not show: no "not found", "unknown" or "N/A" cells, no empty table, no heading with nothing under it (`lint-kb` rejects them), including Open questions when there are none. Standard: knowledge-work playbook, section 12. -->

> <The same one-line summary.>

<!-- Describe one component: its job, boundaries, what it talks to, how to run it, who owns it.
     One flowchart showing the component and its direct neighbours (about a dozen nodes at most); every box and arrow
     must be named in a cited statement below. The review banner is generated (sync-status.mjs).
     Every paragraph, list item and table row ends with a footnote marker; definitions go in "Evidence". See templates/page.md. -->

## What it is responsible for

<Two or three sentences, each backed by a footnote. What it owns, as the code shows.> [^1]

## How it connects

```mermaid
flowchart LR
  Caller[Caller] --> This[This component]
  This --> Store[(Datastore)]
  This --> Other[Other service]
```

| Neighbour | Direction | How (HTTP, queue, shared table, ...) |
|---|---|---|
| <neighbour named in the code> | in / out | <as the cited code shows> [^2] |

## Run it and test it

<Commands as the repository's README, scripts or CI define them, each cited. Mark which you ran. Never include credentials: say where they are configured.> [^3]

## Who to ask

<Names from commit and review history, each cited to the commit list or PR. Say what they worked on, not what they "know".> [^4]

## Open questions

<Gaps, each as a question, also in [open-questions](../open-questions.md).>

## Evidence

[^1]: [<source-id>@<commit>] <path/to/file.ext>:<first>-<last>
[^2]: [<source-id>@<commit>] <path/to/file.ext>:<first>-<last>
[^3]: [<source-id>@<commit>] <path/to/file.ext>:<first>-<last>
[^4]: [<source-id>] L<first>-<last> "<verbatim line from the repo snapshot's commit list>"
