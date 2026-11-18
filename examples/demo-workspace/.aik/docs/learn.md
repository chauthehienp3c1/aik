# Learn: service pages and a map from code

Use this after code repos are registered and located. With `knowledge.profile: software` (default), static learn extracts **Spring** Java/Kotlin facts; other stacks stay open questions until a profile exists.

## Scope in chat

```text
/aik-learn
/aik-learn order-service payment-service
/aik-learn --depth deep
/aik-learn --role developer
```

- **No repo names** — every `type: repo` source in the manifest.
- **Named repos** — only those clones.
- **`--depth deep`** — extends catch-up pages in place (more flows, rules, retries).
- **`--role <id>`** — reading order in `roles/<role>.md` only; does not change the pages.

## What you get

- One page per service: `kb/system/<repo>.md` (from `templates/service.md`), plus the main request path on `kb/flows/<repo>-<flow>.md` (`templates/service-flow.md`).
- **Two or more repos in scope:** `kb/system/service-map.md` with matched edges only; others sit in **Not drawn**.

Default **catch-up** covers purpose and package layout, **inbound** REST/events and **outbound** clients/topics, **schedulers**, a cited **erDiagram** and table per database, linked flow pages (sequence + **Follow one request** table per main use case), context diagram + **Connections** table, rules on the surface, layout, doc-vs-code, and open questions.

Run `node scripts/learn.mjs outline <repo> --json` before writing prose: it groups `facts` into page sections and emits an `erDiagram` skeleton from migrations and JPA entities.

## Map legend and table (shape)

Legend (verbatim under the diagram):

```text
Legend: solid arrow = REST; dotted arrow = Kafka/MQ; thick arrow = database or cache.
```

One row per flowchart arrow:

| From | To | Type | What | Evidence |
|---|---|---|---|---|
| order-service | payment-service | REST | POST /payments/charge | [^1] |

## Commands

| Command | What it does |
|---|---|
| `aik run learn scope [repo ...]` | List repos in scope (from the workspace you are in or `--ws <name>`) |
| `aik run learn facts <repo>` | JSON facts for one repo |
| `aik run learn outline <repo>` | Grouped page outline + erDiagram skeleton |
| `aik run learn edges [repo ...]` | Join edges across repos |
| `aik run learn check <kb/page.md>` | Structural checks on a service or map page |

Same from the workspace scripts folder: `node scripts/learn.mjs <subcommand> …`

Exit codes: `0` ok, `1` error, `2` check found problems.

Scripts list facts and edges from static analysis. The agent writes short cited prose and diagrams on top — it does not invent payloads, draw ambiguous edges, or state unresolved channel names as facts. REST extraction treats method-less `@RequestMapping` on controllers as **ANY**; the same on Feign clients stays unresolved. Samples are labelled **real** or **derived from the class, not observed**; gaps go to `kb/open-questions.md`.

Publishing is unchanged: **`/aik-publish`** when you want a site or bundle.

## Workspace config: `knowledge.profile`

Optional top-level block in `aik.config.yaml`. Set it by hand when the workspace is not a software system the team learns from code.

| Value | Meaning |
|---|---|
| *(omitted)* or `software` | Default. `learn check` requires catch-up service sections (`templates/service.md`) and an **erDiagram** under **Database** on `kind: component` pages under `kb/system/`. |
| `general` | Skips those two checks only; map pages, legends, tables, diagrams, and every other learn check behave the same. |

The engine does not infer this value from folder names or content.