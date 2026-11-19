---
title: <Service name, e.g. "order-service">
summary: <One line: what this service does in the system.>
roles: [all]
kind: component
sources:
  - repo: <source-id>
    paths: [<service/root/>]
verified_at: { date: YYYY-MM-DD, commit: <hex-commit-hash> }
evidence: documented-only            # verified only after /aik-verify; until then documented-only
---

# <Service name>

<!-- Optional starting point, not a schema: keep the sections your sources can fill, rename or reorder them to suit the field, and skip the rest. Leave out what the sources do not show: no "not found", "unknown" or "N/A" cells, no empty table, no heading with nothing under it (`lint-kb` rejects them), including Open questions when there are none. Standard: knowledge-work playbook, section 12. -->

> <The same one-line summary.>

<!-- Run `node scripts/learn.mjs outline <repo> --json` and fill each section from that output plus cited prose.
     Every factual sentence ends with a footnote; unresolved outline items go to Open questions.
     Main use-case sequences live on kb/flows/<repo>-<flow>.md (templates/service-flow.md); link them here.
     See AGENTS.md and templates/page.md. -->

## Purpose and structure

<Business role in plain language — README, package metadata, or inventory.> [^1]

| Area | What the code shows | Evidence |
|---|---|---|
| Entry points | <@SpringBootApplication class or documented main> | [^2] |
| Packages | <top-level Java packages or module layout> | [^3] |

## Inbound surface

### REST / HTTP

| Method | Path | Purpose (as the handler or OpenAPI states) | Validation / auth | Downstream effects (cite) | Evidence |
|---|---|---|---|---|---|
| <POST> | </path> | <one line> | <@PreAuthorize or Bean Validation, when the handler has one> | <Kafka, DB or Feign call, traced in the handler> | [^4] |

### gRPC

<!-- Only when the facts list a gRPC service; otherwise leave this subsection out. -->

| Service / method | Purpose | Evidence |
|---|---|---|
| <service and method> | <what it does, as the code shows> | [^5] |

### Consumed events

| Channel | Producer (if known) | Topic / queue | Payload / schema | Handling | Evidence |
|---|---|---|---|---|---|
| <Kafka/MQ> | <producing repo, when matched> | <name> | <Avro/OpenAPI sample> | <listener class purpose> | [^6] |

## End-to-end flows

| Flow | Page | What it covers |
|---|---|---|
| <Main use case> | [../flows/<repo>-<flow>.md](../flows/<repo>-<flow>.md) | <one cited line> [^7] |

<!-- One sequenceDiagram per linked flow page (templates/service-flow.md). -->

## Outbound surface

### Downstream REST clients

| Client | Method | Path / target | Timeouts / retries (if stated in config) | Evidence |
|---|---|---|---|---|
| <Feign / WebClient> | <POST> | </path> | <feign.client setting> | [^8] |

### Produced topics and queues

| Channel | Name | Known consumers | Evidence |
|---|---|---|---|
| <Kafka> | <topic> | <matched repo> | [^9] |

## Schedulers and jobs

| Schedule | Method / class | What it does | Why it exists | Side effects | Evidence |
|---|---|---|---|---|---|
| <cron or fixedRate expression> | <method> | <behaviour from code comments or body> | <comment or doc that says why> | <DB/Kafka/REST> | [^10] |

## Database

```mermaid
erDiagram
  <table_name> {
    string <column> PK
  }
```

| Table | Purpose | Columns (type, meaning, constraints) | Read / write code | Evidence |
|---|---|---|---|---|
| <orders> | <as migration or entity states> | <id VARCHAR PK, …> | <JpaRepository / SQL cite> | [^11] |

## Context

```mermaid
flowchart LR
  svc["<Service>"]
  store[("Postgres: <Datastore>")]
  svc ==>|"reads and writes"| store
```

Legend: solid arrow = REST; dotted arrow = Kafka/MQ; thick arrow = database or cache.

## Connections

| From | To | Type | What | Evidence |
|---|---|---|---|---|
| <Service> | Postgres: <Datastore> | database | <Datastore> | [^12] |

## Business rules

- <One plain line per rule or validation the code shows.> [^13]

## Code layout and main libraries

<Package layout and main dependencies as the build files list them, cited.> [^14]

## Documents versus code

| Doc says | Code says | Status |
|---|---|---|
| <claim from an ingested doc, cited> | <what the code shows, cited> | open finding / aligned / doc-only |

## Open questions

<Gaps and unresolved facts as questions — also list each row from `learn.mjs outline` openQuestions.>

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
[^14]: [<source-id>@<commit>] <path>:<first>-<last>