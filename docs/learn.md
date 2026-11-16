# Learn: service pages and a map from code

Use this after code repos are registered and located. The first release reads **Spring** code only.

1. **Start.** In Cursor chat (not the terminal):

   ```text
   /aik-learn
   ```

2. **Scope.** The skill runs `node scripts/learn.mjs scope` — with no names, every `type: repo` source; with names, only those repos. Missing ingest or clone → the script tells you what to run next.

3. **Depth.** Default **catch-up**: what each service does, how it connects, one main flow, rules on the surface, layout, doc-vs-code, open questions. **Deep** adds every flow, transactions, error/retry paths, cache invalidation, and the full rules list (it extends the catch-up pages).

4. **What you get.** One page per service under `kb/system/<repo>.md` (from `templates/service.md`) and, when two or more repos are in scope, `kb/system/service-map.md`. Only **matched** integration edges appear on the map; others sit in "Not drawn" as questions.

5. **Role.** Optional `--role` changes the reading path in `roles/<role>.md` only — not the service pages.

## What it will and will not do

Scripts list facts and edges from static analysis. The agent writes short cited prose and diagrams on top — it does not invent payloads, draw ambiguous edges, or state unresolved channel names as facts. Samples are labelled **real** or **derived from the class, not observed**; gaps go to `kb/open-questions.md`.

Runtime topics, reflection, and dynamic routing stay as open questions in this version.

## Commands

| Command | What it does |
|---|---|
| `aik run learn scope [repo ...]` | List repos in scope |
| `aik run learn facts <repo>` | JSON facts for one repo |
| `aik run learn edges [repo ...]` | Join edges across repos |
| `aik run learn check <kb/page.md>` | Structural checks on a service or map page |

Exit codes: `0` ok, `1` error, `2` check found problems.

Publishing is unchanged: **`/aik-publish`** when you want a site or bundle.