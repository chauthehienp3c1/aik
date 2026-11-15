# Schemas

Three file formats are versioned together by `schema_version` (see `version.json`):

| File | Format | Owned by |
|---|---|---|
| `config.schema.json` | `atlas.config.yaml` | the team (engine rewrites only `engine_version`, `schema_version` and the `sources` block) |
| `manifest.schema.json` | `sources/manifest.yaml` | written by `scripts/ingest.mjs`; committed |
| `frontmatter.schema.json` | the block at the top of every `kb/` page | the team and the agent |

The schemas are plain JSON Schema (draft-07 keywords), checked by a small validator in
`scripts/lib/schema.mjs`. It understands only the keywords these files use, so keep new
schema keywords within: `type, enum, const, pattern, minLength, maxLength, minimum,
minItems, maxItems, items, required, properties, additionalProperties, oneOf, if/then/else, $ref`.

## Page frontmatter at a glance

```yaml
title: Order checkout flow
summary: How an order goes from cart to paid, and where it can fail.   # one line, <= 200 chars
roles: [developer, ba-product, qa]          # or [all]
sources:
  - repo: shop-api                          # a source id from sources/manifest.yaml
    paths: [src/checkout/, src/payments/]   # what the claim rests on; check-stale watches these
  - markdown: checkout-design-doc
verified_at: { date: 2026-11-15, commit: a1b2c3d }   # commit: the repo commit the page was checked against
evidence: verified                          # verified | documented-only | inferred
kind: flow                                  # optional; otherwise derived from the folder
status: placeholder                         # optional; only on pages nobody has filled in yet
```

Note the departure from a free-form `confluence: "PAY/Checkout design"`: the value of each
source key is the **source id** from the manifest, so that `check-stale` can look up when the
source last changed. Register the Confluence page (via its export) first, then cite its id.

## Migrations

When a release changes a format, bump `schema_version` and add
`migrations/NNNN-from-A-to-B.mjs` exporting `async function migrate({ workspace })`
(returns an array of human-readable strings describing what it did). `atlas upgrade` runs
the chain from the workspace's `schema_version` to the engine's. There are no migrations yet:
version 1 is the first format.
