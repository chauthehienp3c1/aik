---
title: Kitchen tickets go through a queue
summary: Checkout publishes kitchen tickets to a queue instead of calling the kitchen display directly; the reason is inferred from one meeting, not recorded.
roles: [tech-lead, developer]
kind: decision
sources:
  - repo: pebble-api
    paths: [src/kitchen/, src/orders/checkout.ts]
  - transcript: kitchen-sync-2026-09-03
verified_at: { date: 2026-11-15, commit: 2d462c2 }
evidence: inferred
---

# Kitchen tickets go through a queue

> Checkout publishes kitchen tickets to a queue instead of calling the kitchen display directly; the reason is inferred from one meeting, not recorded.

*Fictional demo content.*

**Status:** Inferred. The queue is in the code; the *reason* comes from a meeting transcript. No decision record, ADR or PR description was found.

## What was decided

When an order is paid, checkout publishes a ticket to the `kitchen-tickets` queue. The kitchen display app reads from the queue. Checkout never talks to the display directly.

## Why

As described in the 3 Sep kitchen sync (a statement of one person, not confirmed elsewhere): the display app used to crash during the Friday rush and tickets were lost. With a queue, tickets wait until the display reconnects. Calling the display directly was considered, but checkout would then block on it.

## Alternatives that were considered (per the same meeting)

| Alternative | Why not |
|---|---|
| Call the kitchen display directly from checkout | Checkout would block on the display, and tickets were lost when it crashed |

## What it means today

- A kitchen outage no longer stops customers ordering.
- Ticket delivery is the display app's job; the code in this repository only publishes. Whether the display app handles duplicates or ordering is unknown (see [open questions](../open-questions.md)).
- The [design doc](../doc-vs-code.md) says tickets go over a WebSocket owned by the ordering service. The code contradicts it.
- Shapes the [system map](../system/map.md) and the [order placement flow](../flows/place-order.md).

## Who to ask

Ada Example said it in the meeting, and wrote the original checkout and ticket code (`git log -- src/kitchen/`). Ask her to confirm the rationale and whether it was ever written down.

## Evidence

- **Verified** - tickets are published to the `kitchen-tickets` queue, after the order is marked paid: `src/kitchen/tickets.ts` (`enqueueTicket`), `src/orders/checkout.ts` (`placeOrder`)
- **Inferred** - the rationale (display crashes during the Friday rush; avoid blocking checkout), because one speaker stated it in transcript `kitchen-sync-2026-09-03` and the code shape is consistent with it; no record or PR confirms it
