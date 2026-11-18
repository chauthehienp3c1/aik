# Backlog quality review

Use this before a backlog refinement or before moving Stories to Ready. It is intended for BA/PO, designer/technical lead, developer and QE review.

## 1. Epic review

- [ ] Describes a meaningful business or system outcome.
- [ ] Has clear in-scope and out-of-scope boundaries.
- [ ] Does not simply repeat a document title or technical component name.
- [ ] Has a business owner and priority.
- [ ] Links to the approved requirement and design baseline.

## 2. Feature review

- [ ] Represents a coherent capability, not a technical layer.
- [ ] Has an outcome the team can explain.
- [ ] Has a sensible set of Stories.
- [ ] Does not duplicate another Feature's scope.
- [ ] Has dependencies and external constraints identified.
- [ ] Is not a disguised list of endpoints, tables, topics or error codes.

## 3. User Story review

- [ ] Describes one coherent behaviour.
- [ ] Has a clear actor or system consumer where useful.
- [ ] Explains why the behaviour is needed.
- [ ] Has clear scope and does not hide unrelated work.
- [ ] Can be estimated by the delivery team.
- [ ] Can be verified by QE.
- [ ] Links to exact requirement/design/mapping sections.
- [ ] Does not copy entire source documents into the ticket.

A technical enabler Story is acceptable when the work has a real technical outcome that cannot sensibly be represented as a task under a behaviour Story. Do not create technical enablers merely to make every component visible in the backlog.

## 4. Acceptance criteria review

For each criterion, ask:

- [ ] Is the starting condition clear?
- [ ] Is the action or event clear?
- [ ] Is the expected response/state/side effect observable?
- [ ] Are relevant data values and error codes identified or linked?
- [ ] Are important negative and boundary cases covered?
- [ ] Is the criterion consistent with the approved design?
- [ ] Can QE derive a test without guessing?
- [ ] Is it free of vague phrases such as “works correctly” or “handles all cases”?

Avoid writing ACs as implementation instructions unless the implementation constraint is necessary to preserve the agreed design.

## 5. Over-decomposition warning signs

Review the backlog again if you see:

- A Feature for every API endpoint.
- A Story for every field or error code.
- Stories that only say “create controller”, “add repository” or “write unit test”.
- The same acceptance criterion repeated across several Stories.
- Stories with no independent test outcome.
- Tickets that depend on many other tickets just to describe one normal business flow.
- Multiple tickets with almost identical descriptions.
- ACs longer than the source requirement because they repeat the design.
- A ticket count that grows every time someone adds a new heading to a design document.

## 6. Under-decomposition warning signs

A Story may be too large when:

- It covers several distinct business capabilities.
- It contains multiple independent workflows with different outcomes.
- It spans unrelated services or teams with separate release dependencies.
- QE cannot define a manageable test scope.
- Developers cannot estimate it without first splitting it.
- It cannot reasonably be completed within the team's normal delivery window.

Do not split just to make every Story the same size. Split at a meaningful behaviour or acceptance boundary.

## 7. The read-back test

Ask one developer and one QE who did not write the ticket to explain:

1. What behaviour is changing?
2. What is explicitly not changing?
3. What does success look like?
4. What should happen on failure?
5. Which source document defines the detailed contract?
6. How will they prove the result?

If they give materially different answers, revise the ticket before development.

## 8. Final readiness decision

```mermaid
flowchart TD
 A[Story drafted] --> B{Business behaviour clear?}
 B -- No --> X[Return to BA / PO]
 B -- Yes --> C{Design and mapping references clear?}
 C -- No --> Y[Return to designer / tech lead]
 C -- Yes --> D{QE can derive tests?}
 D -- No --> Z[Refine acceptance criteria]
 D -- Yes --> E{Developer can estimate?}
 E -- No --> R[Resolve scope / dependency / design gaps]
 E -- Yes --> F[Ready for planning]
```

## 9. Sign-off

| Role | Confirms |
|---|---|
| PO / BA | Business intent, scope, rules and priority |
| Designer / Technical Lead | Design consistency, dependencies and technical constraints |
| QE | Testability, scenarios, data and expected results |
| Developer representative | Feasibility, sizing and implementation understanding |

A Story is ready when all four roles understand the same expected behaviour. It is not ready merely because all fields in the tracker have been filled in.
