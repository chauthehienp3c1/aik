# Change and versioning templates

> **Fictional and illustrative.** Copy the structure into the project's tools; IDs follow local conventions.

## A. Change record (CR)

```markdown
# CR-XXX — <short title>

## Record control
- Status: Proposed | Approved | Closed
- Decision status:
- Delivery status:
- Requester:
- Owner:
- Requested date:
- Baseline artefact/version:
- Related records:

## 1. Request and reason
**Request:**
**Problem/opportunity:**
**Expected outcome:**
**Evidence/source:**

## 2. Scope
### In scope
### Explicitly out of scope

## 3. Baseline
Link to exact approved source.

## 4. Delta
| Area/item | Baseline | Proposed | Label | Notes |
|---|---|---|---|---|
| | | | NEW / CHANGED / REMOVED / UNCHANGED / IMPACTED / OPEN | |

## 5. Impact assessment
| Area | Impact | Action |
|---|---|---|

## 6. Options and recommendation

## 7. Decisions
| Decision ID | Decision | Authority | Date | Link |

## 8. Delivery breakdown
| Item | Action | CR link | Status |

## 9. Verification and closure

## 10. Append-only updates
| Date | Author | Update | Reason |
```

## B. Decision record (ADR)

```markdown
# ADR-XXX — <title>
- Status: Proposed | Accepted | Rejected | Superseded
- Date:
- Owner:
- Related CR(s):

## Context
## Options considered
## Decision
## Rationale
## Consequences
## Supersedes / superseded by
```

## C. Design revision summary (top of controlled design)

```markdown
## Document control
- Document ID:
- Version:
- Status:
- Owner:
- Effective date:
- Related CRs:

## Revision summary
| Version | Date | CR | Material change | Status |

## Current design
(Approved behaviour only — link CRs for history)
```

## D. Scope amendment

```markdown
# Scope amendment — CR-XXX / amendment N
- Date:
- Requested by:
- Decision status:
- Original approved scope reference:

## New information
## Why original scope is insufficient
## Additional / changed / removed scope
## Impact on timeline, cost, risk, dependencies
## Options and recommendation
## Decision and authority
## Updated delivery references
## Prior scope commitments (preserved)
```

## E. Change register row

| CR ID | Title | Baseline | Decision | Delivery | Effective | Owner | Artefacts |
|---|---|---|---|---|---|---|---|

Feature and User Story templates live in `../../engineering-artifacts/playbook.md` section 8 — not duplicated here.