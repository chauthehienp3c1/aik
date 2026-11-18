# Sample major change — unresolved payment outcome after downstream timeout

> **Fictional and illustrative.** Components, status names and interfaces are training placeholders. Replace every assertion with verified contracts and approved status models before use.

## Document control

| Field | Value |
|---|---|
| Design baseline | `TDD-PAY-GW` v4.1 Approved (fictional) |
| Change record | CR-PAY-089 |
| Decision record | ADR-PAY-012 (pending) |
| Status of this pack | Proposed for review |

## 1. Business outcome

Reduce incorrect treatment of ambiguous downstream timeouts as confirmed payment failures and give a controlled path from unresolved to confirmed outcome.

**Change size:** Large — orchestration, status model, integration, operations, channels and regression surface.

## 2. Baseline (conceptual)

```mermaid
flowchart LR
    A[Channel] --> B[Payment gateway]
    B --> C[Core banking interface]
    C -->|Response| D[Record outcome]
    D --> E[Return to channel]
    C -. timeout .-> F[Timeout handler]
    F --> G[Outcome per current rules — verify in baseline]
```

**Evidence gap:** Baseline timeout behaviour and resulting business status were not supplied in source material. Do not assume failure, success or retry without the authoritative `TDD-PAY-GW` section.

## 3. Target (conceptual proposal)

```mermaid
flowchart TD
    A[Channel] --> B[Payment gateway]
    B --> C[Core banking interface]
    C -->|Definitive response| D[Record confirmed outcome]
    D --> E[Publish agreed outcome]
    C -. timeout .-> F[Record unresolved outcome]
    F --> G[Resolution mechanism]
    G --> H{Outcome established?}
    H -->|Yes| I[Update original payment]
    I --> E
    H -->|No| J[Route per policy]
    J --> K[Operations / reconciliation]
```

## 4. Delta summary

| Area | Baseline | Target | Label |
|---|---|---|---|
| Timeout interpretation | Verify in v4.1 | Timeout ≠ confirmed failure without contract guarantee | CHANGED |
| Status model | Unknown | Unresolved vs confirmed states | CHANGED |
| Blind resubmit on timeout | Verify | Resolve or use approved idempotency before new submission | CHANGED |
| Success path | Approved in v4.1 | No change requested | UNCHANGED |
| Reconciliation / ops queues | Verify | Visibility for ageing unresolved cases | IMPACTED |
| Downstream lookup API | Unknown | Conditional on interface owner | OPEN |
| Channel event contract | v4.1 contracts | Pending and final outcome messages | CHANGED |

## 5. Scope evolution (scope ledger excerpt)

| Item | Baseline | Delta | Label | Decision |
|---|---|---|---|---|
| Unresolved status | Not in model | Add or reuse state with business approval | CHANGED | OPEN |
| Resolution via lookup | Unknown capability | Query by original reference if supported | NEW | OPEN |
| Late response handling | Verify v4.1 | Reconcile with current payment state | CHANGED | Proposed |
| Customer-facing wording | Unchanged scope | Separate comms CR if needed | IMPACTED | OPEN |

## 6. ADR-PAY-012 (draft)

**Context:** A client-side timeout does not prove downstream business failure.

**Options:**

1. Represent timeout as unresolved until lookup or reconciliation establishes outcome.
2. Treat timeout as failure per existing contract (only if downstream guarantees that semantics).

**Recommendation (pending authority):** Option 1 when lookup or idempotency exists; otherwise operational path with explicit SLA — record in CR-PAY-089.

**Status:** Proposed — not Accepted until ADR owner signs.

## 7. Feature map (candidate — not approved backlog)

| Feature | Outcome | Label |
|---|---|---|
| F-01 Outcome lifecycle | Distinguish confirmed from unresolved | CHANGED |
| F-02 Resolution | Establish original outcome safely | NEW |
| F-03 Late / duplicate response | Race-safe reconciliation | CHANGED |
| F-04 Channel handling | Pending and final notifications | CHANGED |
| F-05 Operations | Exception queue and procedure | IMPACTED |

Story decomposition follows `../../engineering-artifacts/playbook.md` section 8; link each Story to CR-PAY-089.

## 8. Version history (design artefact)

| Version | Date | CR | Material summary | Status |
|---|---|---|---|---|
| v4.1 | 2025-11-10 | — | Approved gateway design (baseline) | Approved |
| v4.2-draft | 2026-03-15 | CR-PAY-089 | Unresolved outcome and resolution journey | Draft |

## 9. Open decisions before commitment

| ID | Question | Label |
|---|---|---|
| D-01 | Authoritative payment status model | OPEN |
| D-02 | Downstream lookup and idempotency contract | OPEN |
| D-03 | Operations ownership and SLA | OPEN |
| D-04 | Channel contract versioning | OPEN |

## 10. Cross-cutting verification

Idempotency, late response, restart mid-resolution, and duplicate submission belong in explicit test scenarios — **IMPACTED** on existing regression packs; do not bury in a single generic engineering task.