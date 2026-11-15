# Migrations

| Migration | What it does |
|---|---|
| `0001-from-1-to-2.mjs` | 0.2.0: adds `grounding.inference: forbid` to the config; records `normalized_hash` per source; adds `.atlas/verify/` to `.gitignore`; lists pages without citations and pages marked `inferred`. Rewrites no page text and invents no citation. |

A migration is `NNNN-from-A-to-B.mjs` exporting `async function migrate({ workspace })`
that edits team files in place (only the formats named in `../README.md`) and returns an
array of strings describing what it changed. `atlas upgrade` runs them in order and shows the
list. They must be idempotent and must not touch anything outside `workspace`.
