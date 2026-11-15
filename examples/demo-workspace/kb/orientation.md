---
title: Pebble Pizza ordering - orientation
summary: What the ordering backend does, its main parts, the flows that matter and what the team has been working on.
roles: [all]
kind: overview
sources:
  - repo: pebble-api
    paths: [src/, README.md]
  - transcript: kitchen-sync-2026-09-03
verified_at: { date: 2026-11-15, commit: 2d462c2 }
evidence: verified
---

# Pebble Pizza ordering - orientation

> What the ordering backend does, its main parts, the flows that matter and what the team has been working on.

*This is the fictional demo workspace: Pebble Pizza is made up. It shows what a filled-in page looks like.*

## What it does and for whom

`pebble-api` is the backend for Pebble Pizza's online ordering. A customer builds a **cart**, the backend turns it into an **order**, charges the card, and hands a **ticket** to the kitchen. Kitchen staff prepare the order and a courier delivers it. Customers get an SMS when the order is ready and when it is out for delivery. See the [glossary](glossary.md) for the terms in bold.

## The main parts

```mermaid
flowchart LR
  C[Customer app] --> API[pebble-api]
  API --> CO[Checkout]
  CO --> PAY[Payments]
  PAY --> PROV[(Card provider)]
  CO --> Q[[kitchen-tickets queue]]
  Q --> KD[Kitchen display app]
  API --> SMS[SMS notifications]
```

The customer app and the kitchen display app are **not** in this repository; the diagram shows them because the code talks to them (see Evidence). Details: [system map](system/map.md).

## The flows that matter most

1. **Placing an order**: cart to paid order to kitchen ticket. See [Placing an order](flows/place-order.md) (that page is currently flagged as possibly out of date: payment handling changed in November).
2. **The order's status life**: from `placed` to `delivered`, and where it can be cancelled. See [Order lifecycle](domain/order-lifecycle.md).

## What the team is working on now

From git history (the last 90 days; code is the best evidence of what is active): a customer SMS when the order goes out for delivery (5 Oct), and one automatic retry of the card charge on transient provider errors (3 Nov). From a meeting: a second kitchen location is "probable" next quarter, but nobody has decided how tickets would be routed. That is discussion only; nothing in the code or tickets confirms it.

## Vocabulary you will hear in meetings

"Ticket" (a kitchen ticket), "the display" (the kitchen display app) and "the Friday rush" (the busiest evening, which drove the queue decision). Only the first two are confirmed by code.

## Open questions

See [open questions](open-questions.md): how tickets would be routed per kitchen, and whether anything cancels unpaid orders.

## Evidence

- **Verified** - `POST /orders` is served by `placeOrder`: `src/server.ts`
- **Verified** - checkout charges the card, marks the order `paid`, then enqueues a kitchen ticket: `src/orders/checkout.ts`
- **Verified** - kitchen tickets go to the `kitchen-tickets` queue: `src/kitchen/tickets.ts`
- **Verified** - SMS on ready and out for delivery: `src/notifications/sms.ts`
- **Verified** - recent work (SMS on 5 Oct, charge retry on 3 Nov): `git log` of `pebble-api`
- **Inferred** - a customer app and a kitchen display app exist outside this repo, because `README.md` calls this the "backend" and `src/kitchen/tickets.ts` publishes for a consumer it does not contain
- **Documented only** - second kitchen location probable next quarter: transcript `kitchen-sync-2026-09-03`, not confirmed anywhere else
