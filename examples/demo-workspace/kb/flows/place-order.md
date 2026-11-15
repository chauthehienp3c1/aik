---
title: Placing an order
summary: How an order goes from cart to paid and into the kitchen queue, and where it can fail.
roles: [developer, ba-product, qa]
kind: flow
sources:
  - repo: pebble-api
    paths: [src/orders/, src/payments/, src/kitchen/]
verified_at: { date: 2026-10-20, commit: 75319f4 }
evidence: verified
---

# Placing an order

> How an order goes from cart to paid and into the kitchen queue, and where it can fail.

*Fictional demo content. This page was verified on 20 Oct at commit `75319f4`. Since then `src/payments/` changed (commit `2d462c2`: the charge is now retried once on transient errors), so this page is deliberately left stale: `check-stale` flags it, and the section on payment failure below is out of date until someone runs the `atlas-refresh` skill.*

## Who and what is involved

The customer app, `pebble-api` (checkout, payments, kitchen tickets), the card provider, and the kitchen display app (see the [system map](../system/map.md)).

## The happy path

```mermaid
sequenceDiagram
  participant C as Customer app
  participant API as pebble-api
  participant P as Card provider
  participant Q as Kitchen queue
  C->>API: POST /orders (cart)
  API->>API: validate cart, create order (placed)
  API->>P: charge
  P-->>API: ok
  API->>API: mark order paid
  API->>Q: publish ticket
  API-->>C: order
```

1. The cart must contain at least one item; an empty cart is rejected before anything is created.
2. The order is created with status `placed`.
3. The card is charged once.
4. On success the order becomes `paid` and a ticket is published to the `kitchen-tickets` queue. The kitchen only ever sees paid orders.

## Where it can fail

| Step | Failure | What happens | Evidence |
|---|---|---|---|
| Validate | Empty cart | Request fails with an error; no order is created | Verified |
| Charge | Provider error | **(as of 20 Oct)** the checkout fails; the order stays `placed`; there is no retry | Verified at `75319f4`; changed since |
| Publish ticket | Queue unavailable | Not handled in the code: `placeOrder` would fail after the card was charged | Inferred |

## Open questions

- What happens to an order left in `placed` after a failed charge? See [open questions](../open-questions.md).

## Evidence

- **Verified** (at `75319f4`) - steps 1-4 and the charge failure behaviour: `src/orders/checkout.ts` (`placeOrder`), `src/payments/charge.ts` (`charge`)
- **Verified** - ticket published to the `kitchen-tickets` queue: `src/kitchen/tickets.ts` (`enqueueTicket`)
- **Inferred** - a queue outage after charging is unhandled, because `placeOrder` has no error handling around `enqueueTicket`; not tested by running it
