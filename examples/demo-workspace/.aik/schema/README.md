# Schemas

`provenance.schema.json` describes `aik-provenance.json` in a publish output folder (not workspace config; not migrated with `schema_version`).
`site-plan.schema.json` describes the optional `publish/site-plan.json` (the published site's menu and landing intro; not migrated with `schema_version`; `scripts/lib/site-plan.mjs` adds the checks a schema cannot, see `publishers/docusaurus.md`).

Six file formats are versioned together by `schema_version` (see `version.json`):

| File | Format | Owned by |
|---|---|---|
| `config.schema.json` | `aik.config.yaml` | the team (engine rewrites only `engine_version`, `schema_version` and the `sources` block) |
| `manifest.schema.json` | `sources/manifest.yaml` | written by `scripts/ingest.mjs`; committed |
| `frontmatter.schema.json` | the block at the top of every `kb/` page | the team and the agent |
| `work.schema.json` | the block at the top of every `work/<ID>/<kind>.md` artifact | the team and the agent; `approval`, `verification` and `completeness_check` are written only by scripts |
| `finding.schema.json` | the block at the top of every `findings/F-NNNN.md` | agents raise findings with `scripts/findings.mjs new`; `decision` is written only by `findings.mjs decide`, at a terminal |
| `ownership.schema.json` | the block at the top of every ownership note under `ownership/` | written by `scripts/own.mjs record`; `signed` is written only by `own.mjs sign` (or `work.mjs approve`), at a terminal. An optional `ownership:` block of `aik.config.yaml` is described in `config.schema.json` |

The schemas are plain JSON Schema (draft-07 keywords), checked by a small validator in
`scripts/lib/schema.mjs`. It understands only the keywords these files use, so keep new
schema keywords within: `type, enum, const, pattern, minLength, maxLength, minimum,
minItems, maxItems, items, required, properties, additionalProperties, oneOf, if/then/else, $ref`.

## Page frontmatter at a glance

```yaml
title: Sign-up flow
summary: How an order goes from cart to paid, and where it can fail.   # one line, <= 200 chars
roles: [developer, ba-product, qa]          # or [all]
sources:
  - repo: app-repo                          # a source id from sources/manifest.yaml
    paths: [src/signup/, src/billing/]   # what the claim rests on; check-stale watches these
  - markdown: design-doc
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

## Work artifacts and findings at a glance

```yaml
# work/PEB-42/story.md                    # file name = <kind>.md, or <kind>-<role>.md for a per-role kind
title: Hold a text until 07:00 when it falls in quiet hours
kind: story                               # a kind from the lifecycle block of the config (or the engine defaults)
owner: priya
origin: notify-story-original             # where the idea came from (a source id, a person, or agent)
parent: work/PEB-42/feature.md            # optional; must be a kind this kind may hang under
derived_from: notify-story-original       # optional: marks a slim artifact; every line then cites that source
tier: medium                              # optional: small | medium | high
paths: [src/notifications/]               # a brief's expected scope, compared by scope-check
```

The sections each kind must have, its word budget and its grounding rules are the `lifecycle` block of `aik.config.yaml` (engine defaults if absent; see `docs/lifecycle.md`).
A finding is a few lines: `id`, `title`, `date`, `raised_by`, `affects`, `status` (`open` or `decided`), and, once a person has decided, `decision` (who, when, `resolution`, and a hash of the finding as it was then).

## Migrations

When a release changes a format, bump `schema_version` and add
`migrations/NNNN-from-A-to-B.mjs` exporting `async function migrate({ workspace })`
(returns an array of human-readable strings describing what it did). `aik upgrade` runs
the chain from the workspace's `schema_version` to the engine's. Migrations so far: `0001`–`0004` (see `migrations/README.md`).
