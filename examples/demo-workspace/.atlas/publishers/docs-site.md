# Publisher: docs site

**Status: PLANNED. Not implemented.** No script exists; `publish: - target: docs-site` in the config does nothing in this engine version.

Intended behaviour, following the [publisher contract](README.md): build a static site from `kb/` and `roles/` (navigation from `kb/index.md`, one section per topic, evidence labels and `verified_at` shown on each page, Mermaid rendered in the browser), deployed one-way to a host the team chooses. The choice of site generator and host is deliberately left open; the first implementation should pick one and document it here.

Note for whoever builds it: a docs site makes the knowledge base readable by people without Cursor or git access. Check who is allowed to see it before deploying, since the content describes the team's internal system.
