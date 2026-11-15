---
title: Glossary
summary: The team's vocabulary for the ordering system, one line per term, and where each is defined in code.
roles: [all]
kind: reference
sources:
  - repo: pebble-api
    paths: [src/orders/, src/kitchen/]
  - transcript: kitchen-sync-2026-09-03
verified_at: { date: 2026-11-15, commit: 2d462c2 }
evidence: documented-only
---

# Glossary

> The team's vocabulary for the ordering system, one line per term, and where each is defined in code.

*Fictional demo content.* Terms marked *heard in meetings* come from a transcript and are not yet confirmed in code; that is why this page's evidence label is "documented only" rather than "verified".

| Term | Meaning | Where it lives |
|---|---|---|
| Cart | The customer's chosen items before checkout. Must not be empty to check out. | `src/orders/checkout.ts` |
| Order | A cart that has been accepted for processing; has a status and a total in cents. | `src/orders/checkout.ts` |
| Order status | Where the order is: `placed`, `paid`, `accepted`, `preparing`, `ready`, `out_for_delivery`, `delivered`, `cancelled`. See [Order lifecycle](domain/order-lifecycle.md). | `src/orders/lifecycle.ts` |
| Charge | The card payment for an order, made through the card provider. | `src/payments/charge.ts` |
| Transient error | A provider failure worth retrying once (HTTP 5xx or timeout). | `src/payments/charge.ts` |
| Ticket | The message that tells the kitchen to make an order. Published when the order is paid. | `src/kitchen/tickets.ts` |
| Kitchen display | The screen app in the kitchen that shows tickets. Not in this repository. | *heard in meetings* |
| Friday rush | The busiest evening; the display app used to crash then. | *heard in meetings* |

## Evidence

- **Verified** - order statuses, charge, ticket, cart rule: the files named in the table
- **Documented only** - "Kitchen display" and "Friday rush": transcript `kitchen-sync-2026-09-03`; the display app is outside this repo, so the term cannot be checked in code
