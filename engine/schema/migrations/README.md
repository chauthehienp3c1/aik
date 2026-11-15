# Migrations

Empty on purpose: `schema_version` 1 is the first format, so nothing migrates to it.

A migration is `NNNN-from-A-to-B.mjs` exporting `async function migrate({ workspace })`
that edits team files in place (only the formats named in `../README.md`) and returns an
array of strings describing what it changed. `atlas upgrade` runs them in order and shows the
list. They must be idempotent and must not touch anything outside `workspace`.
