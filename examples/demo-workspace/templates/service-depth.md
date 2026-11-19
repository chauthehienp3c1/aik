---
title: <Service or repo id>
summary: <One line: responsibility and boundaries of this service or repository.>
roles: [all]
kind: component
layer: depth
sources:
  - repo: <source-id>
    paths: [<repo/root/>]
    commit: <hex-commit-hash-for-this-repo>
verified_at: { date: YYYY-MM-DD, commit: <hex-commit-hash> }
evidence: documented-only
---

# <Service or repo id>

<!-- Optional starting point, not a schema: keep the sections your sources can fill, rename or reorder them to suit the field, and skip the rest. Leave out what the sources do not show: no "not found", "unknown" or "N/A" cells, no empty table, no heading with nothing under it (`lint-kb` rejects them), including Open questions when there are none. Standard: knowledge-work playbook, section 12. -->

> <The same one-line summary.>

<!-- Depth reference page: no reading-time cap; several diagrams allowed (≤12 nodes each).
     Fill the sections that sources/inventory/<id>.json items and ingested docs support; use tables where noted.
     Skip a section with no evidence instead of leaving it empty; if the gap matters, add an open question. End with Not covered yet for inventory gaps.
     Delete this comment before you save. -->

## Purpose and boundaries

<What this component owns and what it does not — cited from README, package metadata, or inventory entrypoints.> [^1]

## How to run locally

<Ordered steps: prerequisites, env, build, run, smoke check — each command cited from Dockerfile, compose, package scripts, Makefile, or README.> [^2]

1. <Step with cited command.> [^3]

## Configuration and environment

| Key / variable | Default (if stated) | Where defined | Evidence |
|---|---|---|---|
| <name> | <value or "not stated"> | <file:lines> | [^4] |

## Endpoints and routes

| Method / route | Purpose (as code or OpenAPI states) | Evidence |
|---|---|---|
| <GET /path> | <detail from inventory or spec> | [^5] |

## Data and messaging

| Kind | Name / topic / table | Evidence |
|---|---|---|
| <db-table / message-queue / …> | <name> | [^6] |

## Dependencies

| Direction | Neighbour | How they connect (cited) | Evidence |
|---|---|---|---|
| upstream | <name> | <call or config> | [^7] |
| downstream | <name> | <call or config> | [^8] |

## Build, CI, and release

<Cited facts from CI workflows, npm scripts, Makefile targets — not a narrative without sources.> [^9]

## Health, observability, and debugging

<Health endpoints, actuator paths, log config, debug ports — table or bullets, each cited.> [^10]

## Ownership

| Area | Owner (from CODEOWNERS or documented owner) | Evidence |
|---|---|---|
| <path or component> | <team or handle> | [^11] |

## Decisions and why

<Only reasons a source records (ADR, PR, decision doc); otherwise leave the item out.> [^12]

## Known risks

<Items a source states: TODO, known issues, skipped tests — each cited.> [^13]

## Open questions

<Gaps and unresolved inventory items as questions; also on [open-questions](../open-questions.md).>

## Main flows

<!-- One sequenceDiagram per main flow when evidence supports it (≤12 participants/messages); link from endpoints table when possible. -->

```mermaid
sequenceDiagram
  participant A as Caller
  participant B as <Service>
  A->>B: <cited request>
```

## Context

```mermaid
flowchart LR
  svc["<Service>"]
  dep["<Neighbour>"]
  svc --> dep
```

## Not covered yet

| Inventory item (kind, name, path:lines) | Why not on this page yet |
|---|---|
| <item> | <e.g. out of scope for this repo, needs ingest, time budget — never silent omission> |

## Evidence

[^1]: [<source-id>@<commit>] <path>:<first>-<last>
[^2]: [<source-id>@<commit>] <path>:<first>-<last>
[^3]: [<source-id>@<commit>] <path>:<first>-<last>
[^4]: [<source-id>@<commit>] <path>:<first>-<last>
[^5]: [<source-id>@<commit>] <path>:<first>-<last>
[^6]: [<source-id>@<commit>] <path>:<first>-<last>
[^7]: [<source-id>@<commit>] <path>:<first>-<last>
[^8]: [<source-id>@<commit>] <path>:<first>-<last>
[^9]: [<source-id>@<commit>] <path>:<first>-<last>
[^10]: [<source-id>@<commit>] <path>:<first>-<last>
[^11]: [<source-id>@<commit>] <path>:<first>-<last>
[^12]: [<source-id>@<commit>] <path>:<first>-<last>
[^13]: [<source-id>@<commit>] <path>:<first>-<last>