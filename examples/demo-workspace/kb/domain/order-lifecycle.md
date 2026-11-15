---
title: Order lifecycle
summary: The statuses an order moves through, and from which statuses it can be cancelled.
roles: [ba-product, developer, qa]
kind: lifecycle
sources:
  - repo: pebble-api
    paths: [src/orders/lifecycle.ts]
verified_at: { date: 2026-11-15, commit: 2d462c2 }
evidence: verified
---

# Order lifecycle

> The statuses an order moves through, and from which statuses it can be cancelled.

*Fictional demo content.*

An order starts as `placed` when checkout creates it and ends as `delivered` or `cancelled`. The allowed moves are defined in one table in the code, so the rules below are exactly what the system permits.

```mermaid
stateDiagram-v2
  [*] --> placed
  placed --> paid
  placed --> cancelled
  paid --> accepted
  paid --> cancelled
  accepted --> preparing
  accepted --> cancelled
  preparing --> ready
  ready --> out_for_delivery
  out_for_delivery --> delivered
  delivered --> [*]
  cancelled --> [*]
```

## Rules in plain language

- **Cancelling is possible only before cooking starts**: from `placed`, `paid` or `accepted`. Once an order is `preparing` it cannot be cancelled.
- `delivered` and `cancelled` are final: nothing moves out of them.
- The status is called `accepted`, not "confirmed" (the AI-generated design draft says "confirmed"; see [doc vs code](../doc-vs-code.md)).
- Customers are texted at `ready` and at `out_for_delivery`.

## Not known from the code

Who moves an order from `paid` to `accepted` (kitchen staff or automatically), and whether anything cancels orders left in `placed`. See [open questions](../open-questions.md).

## Evidence

- **Verified** - the statuses and every allowed transition: `src/orders/lifecycle.ts` (`transitions`)
- **Verified** - SMS at `ready` and `out_for_delivery`: `src/notifications/sms.ts`
