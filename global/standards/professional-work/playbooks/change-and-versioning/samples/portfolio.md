# Sample portfolio — hierarchy, CRs and two repositories

> **Fictional and illustrative.** Project names, outcomes, IDs and dates are invented. They demonstrate portfolio-level change control, not a real organisation.

## 1. Problem the model must solve

A delivery group runs several products. Stakeholders ask:

- Which business outcome does this ticket support?
- If a shared API changes, which Epics and releases are **IMPACTED**?
- What was in scope when BO-A1 was approved versus what was added later?

Answers come from a **hierarchy** (outcome → Epic → Feature → Story) plus a **change-control layer** (CR, ADR, scope ledger) that crosses projects. History does not belong only inside ticket titles.

## 2. Hierarchy (logical)

```text
Portfolio
+-- Project Atlas
|   +-- BO-AT-01: Reduce payment enquiry volume
|       +-- EP-AT-10: Gateway reliability
|           +-- FEAT-AT-101: Timeout handling
|               +-- US-AT-1001
+-- Project Beacon
    +-- BO-BC-01: Channel status accuracy
        +-- EP-BC-05: Event contract
            +-- FEAT-BC-051: Pending payment status
```

Map hierarchy labels to the team's tracker per `../../engineering-artifacts/playbook.md` (scope paragraph).

## 3. Cross-project change

```text
Regulatory driver
      |
      v
CR-PORT-014  (portfolio change)
      |
      +--> Atlas / BO-AT-01 / EP-AT-10 / FEAT-AT-101
      +--> Beacon / BO-BC-01 / EP-BC-05 / FEAT-BC-051
      +--> ADR-PORT-006 (shared status semantics)
      +--> Test evidence / release tags
```

**CR-PORT-014** is the bridge: one delta description, many delivery links.

## 4. Scope ledger excerpt (portfolio)

| Item | Baseline at approval | Later delta | Label | Decision |
|---|---|---|---|---|
| Shared payment status enum | v1.0 approved | Add `UNRESOLVED` | CHANGED | Approved |
| Beacon channel API v2 | In scope | No change | UNCHANGED | Confirmed |
| Atlas reconciliation dashboard | Out of scope | Add ageing view | NEW | Deferred |

## 5. Confluence-style layout (example)

```text
Payments programme space
+-- 00 Change register
+-- 01 Current gateway design (approved pointer)
+-- 03 Decision log
+-- 04 Delivery links (tracker)
+-- Archive (superseded PDF snapshots)
```

Current design page: approved version at top, body describes today only, footer lists recent CR IDs — not full CR text.

## 6. Git / Markdown layout (example)

```text
docs/
  change-register.md      # index rows
  changes/CR-PORT-014.md    # body
  adr/ADR-PORT-006.md
design/
  payment-gateway.md      # v2.0 Approved; CR links in revision table
```

Workflow: branch `cr/PORT-014-unresolved-status` → PR with CR ID → tag `design-payment-gateway-v2.1` after approval.

## 7. What not to do

- Encode full history inside Story descriptions (**REMOVED** anti-pattern).
- Use **Proposed** or **Draft** as a delta label in the ledger — use status fields instead.
- Duplicate Feature / Story templates here — use `../../engineering-artifacts/playbook.md`.