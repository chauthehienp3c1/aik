---
source_id: notify-story-original
type: markdown
location: notify-story.md
trust: ai-or-undated
fetched: 2026-11-15
content_hash: a12afb2d24d00b4d0117fdb62144775603205f69c2df408e3a34555052b27f00
adapter: markdown
---

# User Story: Quiet Hours for Customer Text Messages

Generated draft - not reviewed.

## Story Overview

As a customer who has placed an order, I want to be notified at appropriate times so that I have a delightful experience and feel confident and informed, and so that my satisfaction with the ordering experience is improved.

## Business Value

This story delivers significant business value by improving customer satisfaction, supporting customer loyalty and reducing contacts to support. It aligns with the strategic objectives of the Customer Notification Experience Enhancement initiative and contributes to a best-in-class customer experience.

## Description

The system sends a text message to the customer when an order changes status. The `notifyOutForDelivery` text is triggered when the order status becomes `delivering`. The customer should receive messages at times that are convenient, and the system should make sure the customer is not disturbed at inconvenient times. The experience should be seamless and customer-centric at all times.

## Acceptance Criteria

Scenario 1: Message due during the day
Given a customer has an order that is out for delivery
When the message is due at 12:00 in the customer's local time
Then the customer receives the text immediately
And the customer is happy with the experience

Scenario 2: Message due during quiet hours
Given a customer has an order that is ready
When the message is due at 23:15 in the customer's local time
Then the text is held and sent at 07:00 local time
And the customer is not disturbed

Scenario 3: Message due during quiet hours, again
Given a customer has an order that is out for delivery
When the message would otherwise be sent between 22:00 and 07:00 local time
Then the system holds the message until 07:00
And the customer is not disturbed at an inconvenient time

Scenario 4: Sending job restarts
Given a text is being held until 07:00
When the sending job restarts before 07:00
Then the text is still sent exactly once
And the customer never receives a duplicate

## Technical Notes

The implementation should follow industry best practices and be consistent with the existing architecture. Appropriate logging and monitoring should be put in place. The solution should be well tested and documented. Order status changes are still recorded immediately; only the text message is held.

## Definition of Done

- Code is complete and reviewed.
- Unit tests are written and passing.
- Documentation is updated.
- The feature is deployed and verified in production.
- The product owner has accepted the story.

## Dependencies and Assumptions

The story assumes that the customer's local time is known. It is assumed that the notification feature is available.
