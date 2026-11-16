---
title: <Service name, e.g. "order-service">
summary: <One line: what this service does in the system.>
roles: [developer, tech-lead]
kind: system
sources:
  - repo: <source-id>
    paths: [<service/root/>]
verified_at: { date: YYYY-MM-DD, commit: <hex-commit-hash> }
evidence: documented-only            # verified only after /aik-verify; until then documented-only
---

# <Service name>

> <The same one-line summary.>

<!-- One service under kb/system/. Scripts supply facts; you write short prose and cite each line.
     Unresolved facts become open questions, not arrows or sentences.
     One context flowchart (≤12 nodes), one sequence diagram for the main flow, sample blocks labelled below.
     Every statement ends with a footnote; definitions go in Evidence. See AGENTS.md and templates/page.md. -->

## What it does

<Three short sentences, each cited: responsibility, main neighbours, what it stores or emits.> [^1] [^2] [^3]

## Input / output / storage

| Kind | What | Evidence |
|---|---|---|
| <REST in / Kafka in / DB / cache / …> | <as the cited fact names it> | [^4] |

## Context

```mermaid
flowchart LR
  svc["<Service>"]
  store[("<Datastore>")]
  svc ==> store
```

Legend: solid arrow = REST; dotted arrow = Kafka/MQ; thick arrow = database or cache.

## Main flow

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
| <1> | <what happens, cited> | see below | [^5] |

Sample (**real**):

```json
{}
```

## Business rules

- <One plain line per rule or validation the code shows.> [^6]

## Code layout and main libraries

<Package layout and main dependencies as the build files list them, cited.> [^7]

## Documents versus code

| Doc says | Code says | Status |
|---|---|---|
| <claim from an ingested doc, cited> | <what the code shows, cited> | open finding / aligned / doc-only |

## Open questions

<Gaps and unresolved facts as questions, also on [open-questions](../open-questions.md).>

## Evidence

[^1]: [<source-id>@<commit>] <path>:<first>-<last>
[^2]: [<source-id>@<commit>] <path>:<first>-<last>
[^3]: [<source-id>@<commit>] <path>:<first>-<last>
[^4]: [<source-id>@<commit>] <path>:<first>-<last>
[^5]: [<source-id>@<commit>] <path>:<first>-<last>
[^6]: [<source-id>@<commit>] <path>:<first>-<last>
[^7]: [<source-id>@<commit>] <path>:<first>-<last>