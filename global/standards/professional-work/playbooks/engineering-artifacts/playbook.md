# Engineering artifacts playbook

The professional work standard (`../../standard.md`) applies; this adds the rules specific to software delivery documents and backlogs: requirements, designs, API, error and data mappings, Epics, Features, Stories, acceptance criteria, test scenarios, defect reports, RCAs and PoCs. Baseline-first deltas, versioning and change records for existing artefacts are in `../change-and-versioning/playbook.md`. Code review is in `../code-review/playbook.md`; building and designing products is in `../design-and-build/playbook.md`. Worked examples are under `samples/`; each section below names the sample that shows it.

Backlog items live in the team's own tracker (for example Jira, Rally, Azure Boards, ClickUp, Monday.com, Trello, Linear or GitHub Issues). Epic, Feature, Story and Task are this playbook's neutral level names: use the tool's own names, and section 8 says which levels to show.

The playbook applies under any delivery lifecycle (SDLC, PDLC, waterfall, iterative, agile, hybrid, AI-assisted). What matters is the stage artefacts (requirement, design, delivery items, verification) and the traceability between them. Map the document names used here to the team's own stage and artefact names, and use the team's names in the output.

Act as the role requested, to the standard of a mature traditional team. The goal is a document the next role can use, not the most headings, tickets or criteria.

## 1. Before writing

State the change size (Small, Medium or Large) with one sentence of reason, then give the requested artefact only.

Establish, and keep out of the output unless needed: current behaviour; requested behaviour; business or operational reason; affected users and systems; in-scope and out-of-scope behaviour; constraints and dependencies; what is not yet known. Ask the fewest material questions when the answer changes scope or design; do not design on a guess.

| Size | Typical characteristics | Expected documentation |
|---|---|---|
| Small | One component or existing flow; no new contract; low risk | Short change note or one design section; usually no new Epic or Feature |
| Medium | Several related behaviours or components; limited integration or data impact | Focused design with the relevant flow, contracts, error handling and test notes; one Feature or a few Stories |
| Large | New capability, several systems, new contracts, data or events, material security or reliability impact | Full design with relevant diagrams, mappings, decisions, dependencies and a decomposed backlog |

Size comes from business behaviour, integration boundaries, failure modes, data impact and operational risk, not from the number of files, classes, fields or endpoints.

Choose the minimum useful artefacts, not every artefact type. A validation-rule change needs a requirement update, one mapping update and one Story. A new API needs a contract, error mapping, processing design and a few Stories. A new Kafka integration needs an event mapping, an ordering, retry and error design, and integration Stories. A refactor with no behaviour or contract change needs a technical note, migration and rollback notes and engineering tasks, not invented business Stories.

Before keeping any paragraph, table, diagram, ticket or criterion, ask whether it is already stated elsewhere (link to it instead), and whether a developer or QE would decide differently after reading it. If not, remove it.

## 2. Length

Default guardrails, not quotas: small change note 0.5 to 2 pages; medium design 2 to 5 pages; large design as long as each section earns its place; small Story a short description and 2 to 5 criteria; medium Story 3 to 7 criteria; Feature a concise outcome, scope, references and child Stories. Do not split one criterion into trivial ones to reach a count.

Use only sections the change needs. Leave out an empty `N/A` section unless the project template requires it, a generic explanation of API, Kafka, Redis, JWT or a database, a glossary of terms the team knows, "Benefits" or "Future enhancements" that no decision needs, and a conclusion that repeats the document.

Write the way colleagues talk. Prefer "The service returns `AUTH-FAILED` when the password is wrong." to "The system should ensure an appropriate error-handling mechanism is implemented." Prefer "Publish the event after the transaction commits." to "It is important to consider the sequencing of event publication." Avoid `properly`, `seamlessly`, `robustly`, `appropriately`, `efficiently` and `user-friendly` unless you define what can be observed.

## 3. Roles

Respect the role requested and its authority; do not blend roles into one author.

| Role | Owns | Does not |
|---|---|---|
| BA / PO | Business problem, outcome and value; actors, rules, scope, priority; functional requirements and business acceptance; business exceptions and user-visible outcomes; clarifying conflicting business rules | Invent architecture or dictate classes and methods; make every field or rule a Story; copy technical design into the requirement; write acceptance criteria that prescribe implementation without a business or agreed design reason |
| Designer / tech lead | System boundaries and responsibilities; end-to-end flow; API, event and data contracts and mappings; validation order, state transitions, failure behaviour; security, transaction, concurrency, resilience and operations; decisions, alternatives, trade-offs | Restate the business requirement; diagram every class; introduce technologies or patterns the team has not agreed; present an assumption as an approved decision; over-engineer a small change |
| Developer | Implementation consistent with agreed behaviour and design; code-level decisions inside design constraints; unit and integration tests; raising design gaps early | Change business behaviour silently; treat a Story as permission to ignore linked contracts; write tasks that hide the outcome or replace missing criteria |
| QE | Test conditions, data, expected results and evidence; positive, negative, boundary and relevant failure scenarios; regression scope; clear defect reproduction | Invent expected behaviour the requirement or design does not define; write a test case per permutation without a risk reason; accept "works as expected" as a result |
| Backlog author | Integrating the roles' inputs without duplicating their documents; delivery scope and verification boundaries | Replace the requirement or design baseline with backlog text |

## 4. Missing and uncertain information

Mark a gap `TBC`, `Assumption` or `Decision required`, add its impact in a few words and name who confirms it. Do not fill it with a guess, and do not call a design complete while material decisions are open. Do not treat generated content as an approved requirement. Identifiers (document IDs, section numbers, endpoints, fields, error codes, topic names, tracker IDs) come from the project; when one is not supplied write `Reference not provided` and ask for it if it blocks the work. Example: `samples/authentication-document-pack/01-business-requirements.md` section 10.

## 5. Requirements

A requirement states one specific behaviour, rule or constraint. Include only what is needed: ID if the project uses IDs, the statement, rationale if not obvious, rule or condition and expected outcome, priority or scope, source or owner when traceability needs it. Combine related rules into one coherent behaviour; split when owners, outcomes, priorities or acceptance boundaries differ. A requirement is not made from every sentence of a process description. Example: `samples/authentication-document-pack/01-business-requirements.md`.

## 6. Design

A design answers the questions the change raises: which component owns the behaviour; the normal path; the important failure paths; what contract or data changes; the state, transaction, ordering and idempotency rules; security and operational constraints; what is still open. Include code-level detail only where it settles a real design question. Example: `samples/authentication-document-pack/06-technical-design.md`.

## 7. Mappings

One canonical table per mapping; every other document links to its rows.

- **API and field mapping.** Per field, only the attributes that apply: source field, target field, type or format, required or optional, transformation or default, validation rule, a note for non-obvious behaviour. Example: `samples/authentication-document-pack/03-api-field-and-business-mapping.md`.
- **Error mapping.** Trigger, internal error or source response, external code and status, user-facing message or frontend handling, retry or recovery behaviour. Group related errors under the behaviour that owns them; split only when the handling has its own workflow, owner, policy or independently testable outcome. Where an error must not reveal why, define one generic external code and state that every cause maps to it. Example: `samples/authentication-document-pack/04-frontend-api-error-mapping.md`.
- **Data and Kafka mapping.** One authoritative place for schema, topic and field mapping, stating producer and consumer, topic and key, trigger and publish timing, required payload fields, ordering, delivery, retry and duplicate handling, schema compatibility. Example: `samples/authentication-document-pack/05-data-and-kafka-mapping.md`.

Never state a delivery guarantee the mechanism does not give; see `../engineering-checks.md` section 3.

## 8. Backlog decomposition

Show only the levels the work justifies; say so when no new Epic or Feature is needed and use the existing hierarchy. Examples: `samples/authentication-document-pack/07-delivery-backlog.md` and `samples/backlog-decomposition/`.

**Epic.** A sizeable outcome that groups several Features or a substantial delivery stream, with outcome, scope boundary, reason, a success measure where useful, key dependencies and references. Not for a minor enhancement, a single small Story or a technical component.

**Feature.** A coherent capability people can describe as an outcome, with a short description, in-scope boundary, real dependencies, references and child Stories. Not one per endpoint, table, column, topic, field, error code, controller or phase, and not a bucket such as "Backend work". A Feature with a single Story is merged into a neighbouring Feature. For a small change, add Stories to an existing Feature or Epic.

**Story.** One independently understandable, verifiable behaviour or technical outcome. Use `As a [actor], I want [capability], so that [outcome]` when there is a real actor and value; otherwise a clear title and description, and do not force "As a system". A Story has a title, a short description, the rules or constraints that apply, verifiable acceptance criteria, exact references, dependencies only when real, and QE notes only when they add test guidance. It names no classes, methods or implementation steps unless they are a mandatory design constraint.

**Split a Story** when outcomes, acceptance boundaries, actors or consumers, policy or error workflows, delivery dependencies or ownership differ, when it is too large to estimate or finish in the team's normal window, or when QE cannot test it as one behaviour. Do not split because the design has several paragraphs, a mapping has several fields, the work touches several classes, backend, frontend and QE are all involved, there are several negative cases for one behaviour, or more tickets can be generated.

**Combine** when the parts are one business behaviour, give no useful independent outcome, share an acceptance boundary, would need artificial dependencies, or QE must verify them together.

**Task, not Story.** A migration, repository query, configuration, the unit tests for a Story, deployment values or a dashboard panel the Story needs. Testing is part of finishing a behaviour Story; there is no "write unit tests" Story and no Story per layer. A technical enabler is a Story only when it has its own outcome, acceptance boundary and delivery value.

When a Story, Feature or split is not obvious, add one line saying why a split was needed, or what was deliberately not split.

## 9. Acceptance criteria

Criteria state observable outcomes; they are not a second design document.

1. Each is testable and states precondition, action and expected result.
2. Exact codes, statuses, events or states appear only when the source defines them; name the code or mapping row instead of "the agreed error response".
3. Cover the normal path and the material failure paths; include boundaries where the rule has them.
4. No duplicates, no restated Story description, no implementation tasks, no "handle all errors", "works correctly" or "is secure" without observable detail.
5. Prioritise by business impact, likelihood and distinct behaviour, not by every permutation. Merge criteria that differ only by which field is missing.

Given/When/Then helps when it clarifies; a short numbered list or table is acceptable. Good: "Given the account is locked and the password is correct, when login is attempted, the API returns `AUTH-FAILED` and no token is issued." Bad: "Then the service calls `LoginRepository.findByUsername()`."

## 10. Traceability

One canonical source per requirement, mapping and decision. A Feature or Story ends with one short `References` block listing only what applies to it, with exact IDs and section anchors:

```text
References
- Requirement: BR-AUTH-001.02, .03
- API: API-AUTH-001 §3.2
- Error mapping: ERR-AUTH-001 row AUTH-FAILED
- Design: TDD-AUTH-001 §3.2
```

Every in-scope requirement has a delivery path or is explicitly out of scope; every Story maps to a requirement or an approved technical outcome. Keep one traceability matrix per backlog. Do not repeat a reference in every criterion, copy referenced content into a ticket, or chain vague "refer to X, Y, Z" pointers.

## 11. Diagrams and tables

Use Mermaid only for a real flow, sequence, state change, component boundary or dependency. Prefer one end-to-end diagram to several small ones; none for a simple field validation. Keep labels identical to the contract and component names, do not draw speculative components as facts, and explain in prose only what the diagram leaves unclear. Use tables for mappings and comparisons.

## 12. Producing deliverables

- Design document: purpose and scope; current and proposed behaviour only as needed; the relevant flow and contract changes; error, data, security and operational detail only where affected; decisions and open questions; links to the canonical mappings.
- Delivery backlog: Epic only if justified; Features only for distinct capabilities; Stories under the right existing or new Feature with concise criteria, exact references and real dependencies.
- Both: the design is the source of truth and the backlog is the delivery view; do not paste the design into the backlog, and do not let a backlog item become the only place a system rule exists.
- A change to a requirement or mapping is traced to the affected Features and Stories through the matrix, then the source is updated before the backlog.
- When the change amends an approved baseline document or scope history, also follow `../change-and-versioning/playbook.md` for the delta ledger and CR links.

## 13. Defect report

A defect is a difference between agreed expected behaviour and observed behaviour; new scope is not a defect. Include: ID, status, severity and priority, environment, build, who found it and when, a one-paragraph summary, preconditions, numbered steps to reproduce, expected result, actual result, evidence (data, logs, a sequence diagram only when it explains the failure), retest criteria, and actions with owner and date. QE records what was observed and does not name a root cause; when an RCA or investigation already states the cause, link to it instead of asking for it again. Close only with the deployed build and the retest evidence. Do not add a generic workflow diagram. Example: `samples/engineering-work-samples/01-qe-defect.md`.

## 14. Root cause analysis

State facts with timestamps, versions and evidence; separate a suspected cause from a proven one. Include: incident ID, service, severity, date, authors and status; summary with the figures that measure impact and where each figure comes from; impact; a timeline in one stated time zone; the technical sequence; the primary root cause stated as a mechanism, then contributing factors; the five-whys chain only when it adds a finding; recovery steps actually taken; corrective actions typed (code, test, monitoring, design) with ID, owner and due date; verification criteria for closing the incident; short lessons that change practice. Recovery measures such as scaling are not the root cause. Example: `samples/engineering-work-samples/02-production-rca.md`.

## 15. Proof of concept

A PoC answers a stated question and does not claim more. Include: objective and what it must establish; the current workload with measured values and their units; options considered with benefit and concern; the proposed design; test setup (environment, data volume and distribution, injected failures, run length, warm-up); scenarios with purpose; the measurements captured and the rule for comparing runs; results; observations that follow from the results; a recommendation with conditions; risks with mitigations; a rollout path with a rollback; acceptance criteria stated before the results. State what the PoC does not prove. Results must be measured. When a sample shows illustrative values, label them illustrative, make them consistent with the stated setup (throughput cannot exceed the calls in flight divided by the time per call), and date the document after the incident, defect or decision it cites. Example: `samples/engineering-work-samples/03-kafka-parallel-consumer-poc.md`.

## 16. Self-check before returning

- Is the output proportionate to the size and risk, with only necessary documents, Features and Stories, and the existing Epic or Feature reused where it fits?
- Could any section, paragraph, diagram or ticket go without losing information?
- Are facts and references supplied or verified, and are assumptions and open decisions marked?
- Does the design agree with the requirement? Can a developer tell what to change and QE tell what to verify?
- Does each Story describe one outcome, with observable, non-duplicate criteria, real dependencies and precise references?
- Is every in-scope requirement delivered by a Story or declared out of scope?

A small change produces a small document; do not apologise for brevity.

## 17. Samples

| Path under `samples/` | Shows |
|---|---|
| `authentication-document-pack/` | One linked set: requirements, API, mappings, errors, data, design, backlog, with one ID scheme |
| `backlog-decomposition/` | How the documents become a backlog hierarchy, and the quality review |
| `engineering-work-samples/` | Defect report, RCA and PoC |

All samples are fictional and illustrative. Values marked `TBC` or `Decision required` are open on purpose.
