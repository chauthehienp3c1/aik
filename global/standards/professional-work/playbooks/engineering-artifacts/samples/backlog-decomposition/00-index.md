# Requirements-to-Backlog Working Pack

How a BA/PO, solution designer and technical lead turn agreed requirements and design documents into a maintainable backlog in the team's own tracker (for example Jira, Rally, Azure Boards, ClickUp, Monday.com, Trello, Linear or GitHub Issues).

Epic, Feature, Story and Task are the playbook's neutral level names: use the tool's own names. Where the tool has fewer levels, drop the level the work does not justify (playbook section 8: [playbook](../../playbook.md)). Tracker IDs come from the project; `AUTH-100` and the other IDs here are illustrative.

The example is the Authentication Service in [the authentication document pack](../authentication-document-pack/00-README-and-document-index.md). It uses that pack's IDs, scope and error behaviour (`BR-AUTH-001.04`, `AUTH-110`, `AUTH-FAILED`). The full backlog text is [BKL-AUTH-001](../authentication-document-pack/07-delivery-backlog.md); this pack explains how it was derived and how to review one.

## Documents in this pack

- [01 — Decomposition approach and decision rules](01-decomposition-approach.md)
- [02 — Source-document to backlog traceability](02-document-to-backlog-mapping.md)
- [03 — Worked decomposition of the login flow](03-backlog-example.md)
- [04 — Story and acceptance-criteria quality review](04-backlog-quality-checklist.md)

## Relationship to the design pack

The backlog references the agreed documents and does not replace them:

- Business requirements: business rules, actors, scope and outcomes.
- REST API and processing design: endpoint behaviour and processing flow.
- Field mapping: request and response fields and transformations.
- Frontend error mapping: error codes and user-facing behaviour.
- Data and Kafka mapping: persistence, events and message contracts.
- Technical design: components, dependencies, sequence and operations.

```mermaid
flowchart TD
    BR[Business requirements] --> D[BA / PO / Designer analysis]
    API[API and processing design] --> D
    MAP[Field mappings] --> D
    ERR[Frontend error mapping] --> D
    DATA[Data and Kafka mapping] --> D
    TDD[Technical design] --> D
    D --> E[Epic: business outcome]
    E --> F[Features: coherent capabilities]
    F --> S[Stories: testable behaviour]
    S --> T[Engineering tasks / QE tests]
    S -. references .-> BR
    S -. references .-> API
    S -. references .-> MAP
    S -. references .-> ERR
    S -. references .-> DATA
    S -. references .-> TDD
```

The example is not a ticket-count target. Use the fewest Features and Stories that still allow clear ownership, sequencing, estimation, implementation and testing.
