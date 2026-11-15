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
evidence: verified                          # verified | documented-only | inferred (inferred is rejected in strict mode)
kind: flow                                  # optional; otherwise derived from the folder
status: placeholder                         # optional; only on pages nobody has filled in yet
verification: { ... }                       # written only by scripts/verify-stamp.mjs (second-agent check, with a hash of the page text)
human_review: { ... }                       # written only by scripts/review.mjs, run by a person (who, when, a hash of the page text)
```

`verification` and `human_review` are records, not settings: do not write them by hand. Each carries a hash of the page text (title, summary, evidence, sources, `verified_at` and body), so any later edit shows the record as out of date. Frontmatter numbers are read as text (so commit hashes survive), which is why `verification.claims_checked` is declared as a string of digits.

Every statement in the body cites a source with a footnote; the formats are in `AGENTS.md` ("Grounding") and checked by `lint-kb` ([docs/lint-kb.md](../../docs/lint-kb.md)). In the manifest, each source also records `normalized_hash`, the hash of its normalized file at ingest, so an edit to a file that quotes are checked against is noticed. In the config, `grounding.inference` is `forbid` (default) or `label`.

Note the departure from a free-form `confluence: "PAY/Checkout design"`: the value of each
source key is the **source id** from the manifest, so that `check-stale` can look up when the
source last changed. Register the Confluence page (via its export) first, then cite its id.

## Migrations

When a release changes a format, bump `schema_version` and add
`migrations/NNNN-from-A-to-B.mjs` exporting `async function migrate({ workspace })`
(returns an array of human-readable strings describing what it did). `atlas upgrade` runs
the chain from the workspace's `schema_version` to the engine's. Migrations so far: `0001-from-1-to-2.mjs` (see `migrations/README.md`).
