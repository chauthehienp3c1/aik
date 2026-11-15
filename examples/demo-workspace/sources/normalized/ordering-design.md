---
source_id: ordering-design
type: markdown
location: ordering-design.md
trust: ai-or-undated
fetched: 2026-11-15
content_hash: bac9df26d08deb039bb7701338b2a29a6f240c6c5343c913011e5eb21c6ef730
adapter: markdown
---

# Pebble Ordering - Design Overview

*Generated draft - not reviewed.*

Pebble Ordering lets customers order pizza online. The ordering service validates the cart, charges the card, and sends a ticket to the kitchen.

## Order statuses

An order moves through: placed, paid, **confirmed**, preparing, ready, out for delivery, delivered. An order that is not paid within 15 minutes is automatically cancelled by the scheduler service.

## Payments

If the payment provider fails, the ordering service retries the charge up to three times with exponential backoff before failing the checkout.

## Kitchen

Kitchen tickets are delivered to the kitchen display over a WebSocket connection owned by the ordering service.

## Notifications

Customers receive an SMS when the order is ready and when it is out for delivery.
