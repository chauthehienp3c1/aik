---
title: Service map
summary: <One line: which services talk, and how.>
roles: [all]
kind: system-map
sources:
  - repo: <source-id-a>
  - repo: <source-id-b>
verified_at: { date: YYYY-MM-DD, commit: <hex-commit-hash> }
evidence: documented-only
---

# Service map

<!-- Optional starting point, not a schema: keep the sections your sources can fill, rename or reorder them to suit the field, and skip the rest. Leave out what the sources do not show: no "not found", "unknown" or "N/A" cells, no empty table, no heading with nothing under it (`lint-kb` rejects them), including Open questions when there are none. Standard: knowledge-work playbook, section 12. -->

> <The same one-line summary.>

<!-- Fictional example in comments only: order-service calls payment-service over REST, publishes order.created,
     and shares Postgres payments; payment-service consumes the topic. Multi-repo pages: pick one verified_at.commit
     (usually the newest repo you re-checked) and cite each repo at its manifest snapshot commit in footnotes.
     Draw only matched edges from learn.mjs edges.
     Put unmatched/unresolved/ambiguous in Not drawn.
     Legend line must sit directly under the diagram with the exact wording learn.mjs check expects.
     Topic or queue: [["Kafka: topic.name"]]; datastore: [("Postgres: table")]; one table row per flowchart arrow. -->

```mermaid
flowchart LR
  orderSvc["<order-service>"]
  paySvc["<payment-service>"]
  topic[["Kafka: <topic.name>"]]
  db[("Postgres: <payments>")]
  orderSvc -->|"REST POST /<path>"| paySvc
  orderSvc -.->|"publishes"| topic
  topic -.->|"consumes"| paySvc
  orderSvc ==>|"reads and writes"| db
```

Legend: solid arrow = REST; dotted arrow = Kafka/MQ; thick arrow = database or cache.

## Who talks to whom

| From | To | Type | What | Evidence |
|---|---|---|---|---|
| <order-service> | <payment-service> | REST | POST /<path> | [^1] |
| <order-service> | Kafka: <topic.name> | Kafka | <topic.name> | [^2] |
| Kafka: <topic.name> | <payment-service> | Kafka | <topic.name> | [^3] |
| <order-service> | Postgres: <payments> | database | <payments> | [^4] |

## Not drawn

<!-- Only when some edge is unmatched, unresolved or ambiguous; otherwise leave this section out. -->

| Type | What | Status | Question |
|---|---|---|---|
| REST | POST /catalog/ping | unmatched | Which service implements this path? |
| kafka | ${app.dynamic-topic} | unresolved | What topic name does the property resolve to at runtime? |

## Evidence

[^1]: [<source-id-a>@<commit>] <path>:<first>-<last>
[^2]: [<source-id-a>@<commit>] <path>:<first>-<last>
[^3]: [<source-id-b>@<commit>] <path>:<first>-<last>
[^4]: [<source-id-a>@<commit>] <path>:<first>-<last>