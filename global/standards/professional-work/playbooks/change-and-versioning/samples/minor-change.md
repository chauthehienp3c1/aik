# Sample minor change — payment search by external reference

> **Fictional and illustrative.** Baseline names, IDs and behaviour are invented to demonstrate baseline-first, delta-labelled change documentation. They are not facts about a real platform.

## Document control

| Field | Value |
|---|---|
| Design baseline | `OPS-PAY-SEARCH` v2.3 Approved (fictional) |
| Change record | CR-PAY-041 |
| Status of this pack | Proposed for review |

## 1. Change record summary (CR-PAY-041)

**Request:** Operations users need to search payment records by an external reference already stored on the payment.

**Problem:** Manual lookup when the operator knows the external reference but not the internal payment ID.

**Expected outcome:** Authorised operations staff can find a payment using the external reference under agreed search rules.

**Baseline:** `OPS-PAY-SEARCH` v2.3 — search by internal payment ID, payer reference and date range only.

## 2. Current state

```mermaid
flowchart LR
    A[Operator] --> B[Payment search screen]
    B --> C[Enter approved criteria]
    C --> D[Search service]
    D --> E[Payment store]
    E --> F[Result list]
```

## 3. Target state (delta highlighted)

```mermaid
flowchart LR
    A[Operator] --> B[Payment search screen]
    B --> C[Enter approved criteria]
    B -. NEW .-> X[Enter external reference]
    C --> D[Search service]
    X -. NEW .-> D
    D --> E[Payment store]
    E --> F[Result list]
```

## 4. Delta ledger

| Area | Baseline | Target | Label |
|---|---|---|---|
| Search criteria | Internal ID, payer reference, date | Add external reference criterion | CHANGED |
| Search service | Evaluates existing criteria | Also evaluates external reference per agreed rule | CHANGED |
| Payment capture | Stores external reference | No change to capture path | UNCHANGED |
| Field population on historical rows | Unknown without data scan | Reuse stored value if present | OPEN |
| Result columns | Existing columns | Whether reference is shown in results | OPEN |
| Payment processing pipeline | Unchanged | Not in scope | UNCHANGED |

## 5. Impact (abbreviated)

| Dimension | Assessment |
|---|---|
| Business process | Reduces manual cross-reference lookup | IMPACTED |
| Data | No schema change if field already stored | IMPACTED |
| Security / access | Must not expose records to roles that could not search before | IMPACTED |
| Performance | Index or scan rule must meet existing search SLA | OPEN |

## 6. Delivery links

Backlog levels and decomposition rules: `../../engineering-artifacts/playbook.md` section 8. This pack shows one Feature and three Stories.

**Feature FEAT-PAY-031** — Search payments by external reference.

| Story | Outcome | Label for scope |
|---|---|---|
| US-PAY-112 | Capture external reference on search form with validation | NEW |
| US-PAY-113 | Match payments by external reference under agreed rules | NEW |
| US-PAY-114 | Regression and performance for combined criteria | IMPACTED |

**UNCHANGED:** Stories for internal ID and date-range search — verify in regression (UNCHANGED).

## 7. Scope ledger row

| Item | Baseline | Requested delta | Label | Decision | Delivery |
|---|---|---|---|---|---|
| External reference search | Not offered | Add criterion and matching | NEW | Proposed | FEAT-PAY-031 |

## 8. History entry (append-only)

| Date | CR | Summary | Version after approval |
|---|---|---|---|
| 2026-03-01 | CR-PAY-041 | Add external reference to operations payment search | `OPS-PAY-SEARCH` v2.4 (pending) |

## 9. Traceability

```text
References
- Requirement: BR-PAY-018 (fictional)
- Design: OPS-PAY-SEARCH v2.3 §2.1
- CR: CR-PAY-041
- Feature: FEAT-PAY-031
```

## 10. Open decisions

1. Exact vs prefix vs partial match — follow existing product convention unless policy says otherwise (**OPEN**).
2. AND vs OR when combined with other criteria (**OPEN**).
3. Duplicate external references across payments — agreed list behaviour (**OPEN**).