# Migrations

| Migration | What it does |
|---|---|
| `0001-from-1-to-2.mjs` | 0.2.0: adds `grounding.inference: forbid` to the config; records `normalized_hash` per source; adds `.aik/verify/` to `.gitignore`; lists pages without citations and pages marked `inferred`. Rewrites no page text and invents no citation. |
| `0002-from-2-to-3.mjs` | 0.3.0: adds a commented-out `lifecycle:` block to the config; creates empty `work/` and `findings/`; lists a hand-written `kb/doc-vs-code.md` for conversion to the generated view without rewriting it. Rewrites no team content. |
| `0003-from-3-to-4.mjs` | 0.13.0: commented `adapters_policy` / `ingest.fetch_urls`, `.gitignore` entries for discover and source history, `sources/history/`. Leaves `adapters:` and team content unchanged. |
| `0004-from-4-to-5.mjs` | Optional `knowledge.profile` (`software` \| `general`) in `aik.config.yaml`. Writes nothing; default behaviour stays `software` when omitted. |

A migration is `NNNN-from-A-to-B.mjs` exporting `async function migrate({ workspace })`
that edits team files in place (only the formats named in `../README.md`) and returns an
array of strings describing what it changed. `aik upgrade` runs them in order and shows the
list. They must be idempotent and must not touch anything outside `workspace`.
