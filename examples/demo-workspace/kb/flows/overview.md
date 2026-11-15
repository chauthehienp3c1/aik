---
title: Flows
summary: The end-to-end flows documented so far; each has its own page.
roles: [all]
kind: reference
sources:
  - repo: pebble-api
    paths: [src/orders/]
verified_at: { date: 2026-11-15, commit: 2d462c2 }
evidence: verified
---

# Flows

> The end-to-end flows documented so far; each has its own page.

*Fictional demo content.*

| Flow | What it covers | Status |
|---|---|---|
| [Placing an order](place-order.md) | Cart to paid order to kitchen ticket | Flagged possibly out of date (payment change in November) |
| [Order lifecycle](../domain/order-lifecycle.md) | Statuses and cancellation rules | Current |

Not yet documented: delivery hand-off to couriers, refunds, order tracking. Add a page with `templates/flow.md` when someone traces one.

## Evidence

- **Verified** - the two flows exist in code: `src/orders/checkout.ts`, `src/orders/lifecycle.ts`
