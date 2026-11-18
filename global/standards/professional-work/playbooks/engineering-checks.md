# Engineering checks

One checklist of engineering concerns, used when building (`design-and-build/playbook.md`) and when reviewing (`code-review/playbook.md`). Stack-specific checks are in `stack-checks.md`.

It is a thinking aid. Apply the sections the change touches, and raise a point only when the change or the source material gives it a credible failure path. Do not paste it into a review or a design.

## 1. Existing system and scope

- Inspect the existing structure, conventions, dependency versions, build, tests and deployment model first, and follow the established pattern unless there is a concrete reason to change it. Do not assume a greenfield project when an existing one was supplied.
- Preserve contracts and compatibility with existing clients, consumers, data, deployments and configuration unless a breaking change is intended and explained.
- Do not add a second library for something the project already does well, and do not rewrite or refactor unrelated code.
- Every significant part of the change is necessary for the stated outcome; unrelated refactoring is not mixed in where it hides risk.

## 2. Correctness and domain behaviour

- Does the change deliver the intended business and technical behaviour, including negative cases?
- Are conditions, boundaries, null and empty values and invalid input handled?
- Are calculations, rounding, currency, time zones, dates and units right?
- Are state transitions and business invariants preserved?
- Does error handling keep the true outcome rather than hide a failure?

## 3. Data, transactions, consistency and delivery guarantees

- Are transaction boundaries right, and can a partial failure leave inconsistent state?
- Are duplicate requests and messages safe, and are idempotency and deduplication requirements met at the business-operation boundary, not only the transport?
- Are ordering and concurrency assumptions valid, and is the ordering key the business key?
- State the real delivery guarantee and where it ends. Do not claim exactly-once effects across a broker, a database and an outside call because the producer or consumer is configured for it; at-least-once with idempotent handling is the usual honest statement.
- Is a timeout treated as an unknown outcome, with a way to find the true state, rather than as proof of failure? The downstream call may have completed.
- Are offsets or acknowledgements committed only when processing is safely complete, and what happens on crash, rebalance, retry and redelivery?
- Do schema changes keep rolling deployments and existing data safe, with migrations that are reversible or recoverable where required? Are indexes, query plans, constraints, retention, backup and deletion considered?
- Is an outward side effect made before a transaction that can still roll back?

## 4. Architecture and design

- Does the change fit the architecture and responsibility boundaries, with sensible dependency direction and business logic in the right layer?
- Is there unnecessary coupling, duplication, indirection or abstraction, or a simpler design that meets the same needs?
- Is the design understandable and maintainable by this team?

## 5. APIs, events and contracts

- Do requests, responses, events and schemas respect their contracts, with consistent names, types, optionality, defaults and meanings?
- Is backward and forward compatibility considered, and could a consumer or partner break?
- Are status codes, error bodies and error mapping consistent, with pagination, filtering and limits bounded?
- Are authentication and authorization explicit, and the contract documentation and contract tests updated?
- Are timeouts, retries and downstream failures handled, and is versioning clear?

## 6. Reliability and performance

- Are resource use, pools, threads, memory and payload sizes reasonable?
- Can the code block, retry without limit, spin, or overwhelm a dependency? Are retries bounded with backoff, and back-pressure bounded?
- Are batching, pagination and rate limits applied where volume needs them?
- Do timeouts and recovery behave under the expected traffic and under failure?

## 7. Security and privacy

- Is authentication and authorization enforced at the correct boundary, with least privilege? A client-side guard is not authorization.
- Is input validated and output encoded, with no path to injection, privilege escalation or data exposure?
- Are secrets, keys, credentials and personal data protected in code, configuration, logs and error messages?
- Is transport and storage secure, and are defaults and configuration safe?
- Do dependency and configuration changes add avoidable risk, including supply-chain risk? Is abuse and resource exhaustion considered?
- Is there an audit trail where the domain needs one? Security is claimed only with the mechanism and its validation.

## 8. Testing

- Do tests verify behaviour and the important failure paths, not implementation details?
- Are boundaries and regressions covered, and would a regression test fail without the fix?
- Is the level right: unit for focused logic, integration for persistence and dependencies, contract for APIs and events, end-to-end for critical journeys, plus accessibility and responsive checks for interfaces and performance or resilience tests when risk calls for them?
- Do mocks hide an integration or contract problem? Are tests deterministic, free of arbitrary sleeps and order dependence, and cleaned up after?
- Where a test is missing, is that justified by risk?

## 9. Operability and delivery

- Can the change be monitored and diagnosed: logs, metrics, traces, alerts, and failures that are observable?
- Are configuration defaults and environment differences safe?
- Does deployment order, or old and new versions running together, matter? Is rollback or recovery practical?
- Are runbooks or setup instructions needed, accurate and in place?
- Are comments and documentation accurate, names and control flow clear, and is duplication introduced where small reuse would help?

## 10. High-integrity flows

For payments, banking and similar flows, also check where relevant:

- duplicate, missing, delayed, reversed and out-of-order transactions;
- idempotency across retries, restarts and failover;
- amount, currency, beneficiary, reference and status integrity;
- reconciliation and traceability;
- replay, dead-letter handling and recovery procedures.

Raise these only when the change or the established system behaviour makes them real.
