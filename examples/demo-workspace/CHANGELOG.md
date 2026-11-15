# Changelog - what changed in the Pebble Pizza knowledge base (FICTIONAL DEMO)

Read this to catch up on "what changed since I last looked". Newest first. Each knowledge-base refresh adds a dated entry;
changes made between refreshes (by `/atlas-ask`, `/atlas-onboard`, or by hand) collect under *Unreleased* until the next refresh.

## Unreleased

- Upgraded to team-atlas 0.2.0 and rewrote every filled-in page with a citation on each statement (code at `2d462c2`, quotes from the registered documents and transcript). Statements that no source stated were removed or became questions: the "customer app" box and the unhandled-queue-outage remark (now questions), the glossary's "Friday rush" is attributed to the speaker, and the decision page no longer says "inferred". No page has a second-agent check or a human review yet.
- Still to do: re-verify `kb/flows/place-order.md` (payments changed in `2d462c2`), then fill in `kb/delivery/overview.md` and `kb/risks-and-debt.md`.

## 2026-11-15 - first onboarding pass (pebble-api 2d462c2, ordering-design, kitchen-sync-2026-09-03)

- Registered three sources; spot-checked `ordering-design`: rated **mixed** (4 of 5 checked claims contradict the code).
- Added `kb/orientation.md`, `kb/glossary.md`, `kb/system/map.md`, `kb/domain/order-lifecycle.md`, `kb/decisions/0001-kitchen-tickets-via-queue.md` (reason from one meeting), `kb/doc-vs-code.md`, `kb/open-questions.md`, and filled `roles/developer.md`.
- Added `kb/flows/place-order.md`, verified earlier at `75319f4` (20 Oct) and now out of date: the card charge is retried once since `2d462c2`.

## 2026-11-15 - workspace created

- Created with team-atlas 0.1.0 (`atlas init`).
