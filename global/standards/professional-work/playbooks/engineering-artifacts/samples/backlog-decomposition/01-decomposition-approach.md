# Traditional approach: Decomposing requirements and design into a backlog

## 1. Start with the business flow, not the document headings

Before creating tickets, the BA/PO and designer should be able to explain:

1. Who uses the capability?
2. What business outcome are they trying to achieve?
3. What is the normal end-to-end flow?
4. What are the important alternate and failure flows?
5. Which system owns each decision and piece of data?
6. What is in scope for this release?
7. What must be proven by QE before the capability can be accepted?

For Authentication Service, the business flow is not “build login API, build Redis, build JWT”. It is:

> A registered user submits credentials. The service validates the request, verifies the credentials, applies account/security rules, creates an authenticated session/token and returns a result the client can use.

The API, database, Redis, JWT and Kafka are design elements used to deliver that behaviour.

## 2. Decide the backlog hierarchy

| Level | Use it for | Do not use it for |
|---|---|---|
| Epic | A sizeable outcome or capability that may span multiple Features or iterations | A technical component, a sprint, or a document |
| Feature | A coherent, demonstrable capability with a clear boundary | Every endpoint, table, topic or design subsection |
| User Story | A user-visible or system-observable behaviour that can be implemented and verified | A list of coding activities or a vague technical bucket |
| Task | Work required to complete a Story, such as schema, configuration, coding or test setup | A substitute for missing acceptance criteria |
| Defect | A difference between agreed expected behaviour and actual behaviour | New scope disguised as a bug |

A Feature can contain several Stories. A Story may require several tasks across backend, frontend, QE and DevOps. Do not create a new Story merely because more than one person or component is involved.

## 3. Find the right Feature boundaries

Create a Feature when at least one of these is true:

- It represents a distinct capability that stakeholders can understand.
- It has a meaningful business or system outcome of its own.
- It can be planned and tracked as a coherent delivery group.
- It has a distinct acceptance boundary or dependency.
- It is large enough to need several Stories.

Keep work in the same Feature when it is part of one capability and splitting it would make progress harder to understand. A Feature that would hold a single Story is merged into the neighbouring Feature whose capability it belongs to.

### Example

Good Feature: `Authenticate a user` (AUTH-110 in the [authentication pack](../authentication-document-pack/07-delivery-backlog.md))

Its Stories:
- Submit login details (AUTH-111).
- Verify credentials and account status (AUTH-112).
- Return login result and tokens (AUTH-113).
- Lock login after repeated failures (AUTH-114).

Do not create Features named:
- `Login Controller`
- `Redis Integration`
- `JWT Library`
- `Error Code Mapping`

Those are implementation areas, not capability outcomes. They may become tasks or design references.

## 4. Find the right Story boundaries

A Story should describe one coherent behaviour and have a result QE can verify.

Ask these questions before splitting:

1. Can the Story be understood without reading five other tickets?
2. Can a developer identify the expected behaviour and relevant design?
3. Can QE define a meaningful test from the acceptance criteria?
4. Does it have a clear start and end?
5. Does it avoid being only an implementation activity?
6. Is it small enough to estimate and complete within the team's normal delivery window?

Split a Story when different behaviour, rules, ownership, dependencies or acceptance outcomes can be independently delivered and tested.

Keep it together when the proposed pieces have no useful independent outcome.

### Split example

Too broad:

> As a user, I want to log in securely.

This may hide request validation, credential verification, account status, token issuance and error behaviour.

Better split:
- Validate the login request before credential verification (AUTH-111).
- Verify credentials and account status; every unsuccessful result returns the same `AUTH-FAILED` response (AUTH-112).
- Issue and return the tokens (AUTH-113).
- Lock login after repeated failures, a separate Story because it has its own policy, configuration and open decision (AUTH-114).

Do not split every failure outcome into its own Story. Unknown username, wrong password and ineligible account are one behaviour with one external response, covered by one criterion.

## 5. Separate behaviour from implementation

A traditional BA/PO defines what the system must do. The designer/technical lead defines the technical approach. Developers decide implementation details within that design and standards.

| Requirement / design statement | Likely backlog treatment |
|---|---|
| User can authenticate with valid credentials | Story behaviour |
| Repeated failures lock login for a period | Separate Story when it has its own policy, configuration and open decision (AUTH-114); otherwise an acceptance scenario |
| API field `username` maps to `userId` | Mapping reference linked from the relevant Story |
| Store refresh token metadata in PostgreSQL | Design constraint / implementation task under the relevant Story |
| Publish the `USER_LOGGED_IN` event | Story acceptance condition if it is part of the capability; otherwise a separately valuable integration Story (AUTH-131, AUTH-132) |
| Use Redis for token/session lookup | Design decision and task, not automatically a Feature |
| Return `AUTH-FAILED` for wrong password, unknown username or ineligible account | Acceptance criterion and error-mapping reference |
| Add an index to `user_id` | Engineering task unless it represents separately deliverable behaviour |

A technical task can be necessary without being a user story. Do not force it into “As a user...” language.

## 6. Build acceptance criteria from the agreed behaviour

Acceptance criteria must let a developer implement and QE verify the same result.

Good criteria specify:
- Preconditions and relevant data.
- Trigger/action.
- Expected system response or state change.
- Important side effects, if any.
- Relevant error response.
- Any ordering, idempotency or security rule that matters.

Use Given/When/Then where it makes the scenario clearer. A short numbered rule or table is equally acceptable when it is more readable.

Avoid:
- “System should work correctly.”
- “Handle all errors.”
- “API should be secure.”
- Copying the full design into acceptance criteria.
- Implementation details that are not required by the design or acceptance boundary.
- Repeating the same rule in the Story description, every AC and a separate checklist.

## 7. Link to the source of truth

Each Feature and Story should contain concise references to the exact document sections it relies on.

Recommended ticket references:

```text
References
- Requirement: BR-AUTH-001.02, .03
- API: API-AUTH-001 §3.2
- Field mapping: MAP-AUTH-001 §3
- Error mapping: ERR-AUTH-001 §2 (`AUTH-FAILED`)
- Design: TDD-AUTH-001 §3.2
```

Use the actual tracker links and document URLs in the project. Do not rely on filenames alone if the document is stored in a managed repository.

Do not copy whole mapping tables into every Story. Include only the fields, codes or events relevant to that Story, or link to the exact rows/section.

## 8. Work through the decomposition in a review session

Recommended participants:
- PO/BA: business intent, scope, rules and priority.
- Designer/technical lead: system boundaries, dependencies, technical risks and design references.
- QE: testability, scenarios, data needs and negative paths.
- Developer representative: sizing, feasibility, sequencing and hidden implementation dependencies.

Suggested sequence:

1. Walk through the end-to-end flow.
2. Agree in-scope and out-of-scope behaviour.
3. Mark major capability boundaries (candidate Features).
4. Identify independently testable behaviour (candidate Stories).
5. Add key acceptance scenarios.
6. Attach exact design/mapping references.
7. Review dependencies and sequencing.
8. Remove duplicate, overly technical or low-value tickets.
9. Have a developer and QE explain the Story back in their own words.

If the developer or QE cannot explain what should happen, the ticket is not ready.

## 9. Control the backlog size

Use these rules:

- One requirement may be covered by several Stories.
- One Story may satisfy several related requirements.
- One mapping document may support many Stories.
- One error mapping table does not mean one Story per error code.
- One Feature may involve several services or layers.
- Do not create a Story solely to make a design section appear in the backlog.
- Keep cross-cutting work visible as tasks or shared Stories only when there is a real delivery/acceptance outcome.

The goal is not maximum traceability through ticket count. The goal is enough traceability to answer: why are we doing this, what must happen, where is it designed, how will QE prove it, and who owns it?

## 10. Definition of Ready

A Story is ready for estimation or development when:

- [ ] Business/system outcome is clear.
- [ ] Scope and exclusions are understood.
- [ ] Acceptance criteria describe observable behaviour.
- [ ] Relevant requirements and design sections are linked.
- [ ] API/data/error mappings are referenced where applicable.
- [ ] Dependencies and assumptions are identified.
- [ ] QE can identify positive, negative and boundary tests.
- [ ] No unresolved design decision blocks implementation.
- [ ] Team can explain the Story without relying on the author.
