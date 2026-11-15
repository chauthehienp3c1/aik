---
title: Doc vs code
summary: Contradictions found between the documents and the code; each is stale documentation or an unfinished intention.
roles: [all]
kind: reference
sources:
  - repo: pebble-api
    paths: [src/orders/lifecycle.ts, src/payments/charge.ts, src/kitchen/tickets.ts]
  - markdown: ordering-design
verified_at: { date: 2026-11-15, commit: 2d462c2 }
evidence: verified
---

# Doc vs code

> Contradictions found between the documents and the code; each is stale documentation or an unfinished intention.

*Fictional demo content.* The code wins for "what happens today". Each row is worth asking the team about: is the document stale, or is the code unfinished?

| # | The doc says | The code does | Ask |
|---|---|---|---|
| 1 | Statuses include **confirmed** (design draft, "Order statuses") | The status is `accepted`; there is no `confirmed` (`src/orders/lifecycle.ts`) | Ada Example (wrote the lifecycle) |
| 2 | An order unpaid for 15 minutes is cancelled by a scheduler service | No scheduler and no timeout exist in this repository; an unpaid order stays `placed` | Ben Sample; maybe a separate service exists |
| 3 | The charge is retried up to three times with backoff (design draft, "Payments") | One retry on transient errors only (`src/payments/charge.ts`) | Ada Example (wrote the retry) |
| 4 | Tickets reach the kitchen over a WebSocket owned by the ordering service | Tickets are published to the `kitchen-tickets` queue; there is no WebSocket code (`src/kitchen/tickets.ts`) | Ada Example |

All four come from [ordering-design](../sources/normalized/ordering-design.md), an AI-generated draft (trust tier 6). Its notification claims were correct, so it is rated "mixed" in the manifest, not "ignore".

## Evidence

- **Verified** - rows 1, 3, 4: the files named in each row, at commit `2d462c2`
- **Verified** - row 2, by absence: no scheduler or timeout code in the repository (searched for `cancel`, `timeout`, `schedule`); a separate service could still exist
- **Documented only** - what the draft claims in each row: source `ordering-design`
