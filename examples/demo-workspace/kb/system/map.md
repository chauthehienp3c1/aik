---
title: System map
summary: The main parts of the ordering backend and how they connect, with what is inside this repository and what is not.
roles: [developer, tech-lead]
kind: system-map
sources:
  - repo: pebble-api
    paths: [src/, .github/workflows/]
verified_at: { date: 2026-11-15, commit: 2d462c2 }
evidence: verified
---

# System map

> The main parts of the ordering backend and how they connect, with what is inside this repository and what is not.

*Fictional demo content.*

## The parts

```mermaid
flowchart TB
  subgraph repo[pebble-api repository]
    S[server.ts routes] --> CO[orders/checkout]
    CO --> LC[orders/lifecycle]
    CO --> CH[payments/charge]
    CO --> KT[kitchen/tickets]
    S --> SMS[notifications/sms]
  end
  CH --> PV[(Card provider)]
  KT --> Q[[kitchen-tickets queue]]
  Q --> KD[Kitchen display app]
```

| Part | What it does | In this repo? | Evidence |
|---|---|---|---|
| `server.ts` | Maps `POST /orders` to checkout | yes | Verified |
| `orders/checkout` | Validates the cart, creates the order, charges, marks paid, enqueues the ticket | yes | Verified |
| `orders/lifecycle` | Defines the order statuses and allowed transitions | yes | Verified |
| `payments/charge` | Charges the card, with one retry on transient errors | yes | Verified |
| `kitchen/tickets` | Publishes a ticket to the `kitchen-tickets` queue | yes | Verified |
| `notifications/sms` | SMS when an order is ready and when out for delivery | yes | Verified |
| Card provider | Takes the payment | no (external) | Inferred |
| Kitchen display app | Consumes tickets | no | Inferred |

## Things worth knowing

- Checkout calls the card provider **before** the ticket is queued, so a failed payment never reaches the kitchen.
- The queue exists so the display app can be down without losing tickets; see the [decision](../decisions/0001-kitchen-tickets-via-queue.md).
- CI runs the test suite on pull requests only: there is no deploy definition in this repository, so how releases happen is unknown (see [open questions](../open-questions.md)).

## Evidence

- **Verified** - routes, checkout steps, lifecycle, charge, tickets, SMS: `src/server.ts`, `src/orders/checkout.ts`, `src/orders/lifecycle.ts`, `src/payments/charge.ts`, `src/kitchen/tickets.ts`, `src/notifications/sms.ts`
- **Verified** - CI is a single test job on `pull_request`: `.github/workflows/ci.yml`; no deploy workflow exists in the repo
- **Inferred** - the card provider and the kitchen display app are external, because the code imports a `provider` it does not define and publishes to a queue it does not consume
