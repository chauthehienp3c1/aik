# Traditional Engineering Work Samples

A linked set of examples from a conventional software delivery team: a defect report, an incident RCA and a PoC. The system is fictional. IDs, measurements and log excerpts are illustrative and are replaced with project evidence in real work.

## Documents

- [QE defect report](01-qe-defect.md) — reproducible defect found in SIT.
- [Production incident RCA](02-production-rca.md) — incident facts, cause, recovery and actions.
- [Kafka Parallel Consumer PoC](03-kafka-parallel-consumer-poc.md) — research, experiment and recommendation.

How to review the fix is in the [code review playbook](../../../code-review/playbook.md).

## Document lifecycle

```mermaid
flowchart TD
 A[Requirement] --> B[QE test execution]
 B --> C[Defect report]
 C --> D[Code fix]
 D --> E[PR review]
 E --> F[Regression test]
 F --> G[Production release]
 G --> H[Monitoring]
 H --> I[Incident RCA if needed]
 I --> J[Corrective action / design change]
 J --> D
```

The PoC is a separate engineering evaluation. It may inform a design change, but it is not proof that a production incident has been fixed.

## Working conventions

- Record facts, timestamps, versions and evidence.
- Separate expected from actual behaviour.
- State assumptions and unknowns.
- Give each action an owner and due date.
- Do not label a suspected cause as root cause until evidence supports it.
