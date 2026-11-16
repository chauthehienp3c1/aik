---
title: Service map
summary: <One line: which services talk, and how.>
roles: [developer, tech-lead, solution-designer]
kind: system
sources:
  - repo: <source-id-a>
  - repo: <source-id-b>
verified_at: { date: YYYY-MM-DD, commit: <manifest-commits> }
evidence: documented-only
---

# Service map

> <The same one-line summary.>

<!-- Draw only matched edges from learn.mjs edges. Put unmatched/unresolved/ambiguous in Not drawn.
     Legend line must sit directly under the diagram with the exact wording learn.mjs check expects.
     Topic or queue: double-bordered node; datastore: cylinder. ≤12 nodes per diagram. -->

```mermaid
flowchart LR
  orderSvc["order-service"]
  paySvc["payment-service"]
  topic{{"order.created"}}
  db[(payments)]
  orderSvc -->|"REST POST /payments/charge"| paySvc
  orderSvc -.->|"Kafka order.created"| paySvc
  orderSvc ==> db
```

Legend: solid arrow = REST; dotted arrow = Kafka/MQ; thick arrow = database or cache.

## Who talks to whom

| From | To | Type | What | Evidence |
|---|---|---|---|---|
| order-service | payment-service | REST | POST /payments/charge | [^1] |
| order-service | payment-service | Kafka | order.created | [^2] |
| order-service | payments (DB) | database | payments | [^3] |

## Not drawn

| Type | What | Status | Question |
|---|---|---|---|
| REST | POST /catalog/ping | unmatched | Which service implements this path? |
| kafka | ${app.dynamic-topic} | unresolved | What topic name does the property resolve to at runtime? |

## Evidence

[^1]: [order-service@<commit>] src/.../PaymentClient.java:<first>-<last>
[^2]: [order-service@<commit>] src/.../OrderEventProducer.java:<first>-<last>
[^3]: [order-service@<commit>] src/.../OrderPaymentsRef.java:<first>-<last>