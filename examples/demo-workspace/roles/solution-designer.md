# Solution designer: reading path (Pebble Pizza demo)

> *Fictional demo.* Understand the ordering system's boundaries, contracts and decisions, and where the design draft and the code disagree. Read in this order. This page only links into [`kb/`](../kb/index.md); the content lives there, so it never goes out of step.

1. [orientation](../kb/orientation.md) - what the backend does, in ten minutes (read this first)
2. [glossary](../kb/glossary.md) - ticket, charge, order status
3. [system map](../kb/system/map.md) - the parts of the repo and what is outside it
4. [doc vs code](../kb/doc-vs-code.md) - which claims in the design draft not to repeat (the kitchen ticket transport is one)
5. [why tickets go through a queue](../kb/decisions/0001-kitchen-tickets-via-queue.md) - an inferred decision worth confirming
6. [placing an order](../kb/flows/place-order.md) - the main request through the parts *(flagged possibly out of date)*
7. [order lifecycle](../kb/domain/order-lifecycle.md) - the statuses and which moves are allowed
8. [open questions](../kb/open-questions.md) - what to ask the team in your first week

Still placeholders for this team: [integrations](../kb/system/integrations.md) and [current work](../kb/current/overview.md). Run `/atlas-onboard` as a solution designer to fill them from the code.
