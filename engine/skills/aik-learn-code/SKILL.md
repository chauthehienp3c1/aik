---
name: aik-learn-code
description: Documents registered parts of the system with cited pages and connection maps from static facts. Use when someone chose document-the-code from learn, points at a repository or service, or runs /aik-learn-code.
disable-model-invocation: true
---

# Aik learn-code

**Standards:** When `standards_dir` is present in `aik resolve --json`, read `standards_dir/playbooks/knowledge-work/playbook.md` first; otherwise follow `AGENTS.md`.

**Writing:** every page, answer and document follows *Write as an expert practitioner* (`standards_dir/playbooks/knowledge-work/playbook.md`, section 12): a senior practitioner's writing, shaped by what this page's reader needs (a newcomer catching up or a member looking something up) and not by a template, leaving out what was not found in derived content and keeping process talk out of the prose. Grounding still wins over style.

Someone needs **short, true** pages about what each service does and how services connect. Scripts read the registered clones and list facts and edges; **you write plain prose and diagrams only on top of that output**. `AGENTS.md` governs citations, diagrams, samples, and review.

**Scripts find; you describe.** Every sentence about the team's system needs a footnote from `node scripts/cite.mjs code <source-id> <path> --lines a-b`. A fact with `resolved: false`, or an edge that is `unmatched`, `unresolved`, or `ambiguous`, is **not** drawn and **not** stated as truth — it becomes a row on `kb/open-questions.md` (or the template's "Not drawn" table on the map). On a `@RestController`, a method-level `@RequestMapping` with no HTTP method is treated as **ANY** (all methods); method-less Feign mappings stay unresolved.

## Budgets

| What | Budget | Why |
|---|---|---|
| Sentences | Short; about two screens per page, then link deeper | New joiners skim first |
| Diagrams | One flowchart per context section; main flow on `kb/flows/<repo>-<flow>.md` (`service-flow.md`); map obeys the 12-node cap | `learn.mjs check` and lint-kb enforce coverage |
| Services | One `kb/system/<repo>.md` at a time; **stop** and say `continue` before the next | Same pause pattern as `/aik-onboard` |
| Depth `catch-up` (default) | Service page plus one main flow page (`kb/flows/<repo>-<main>.md`); rules surface, layout, doc-vs-code, open questions | Enough to orient |
| Depth `deep` | Everything in catch-up **plus** every traced flow page, transactions, error/retry paths, cache invalidation, full rules list | Reuses catch-up pages — extend in place |
| Reader | Vocabulary and which pages to read first adapt to the person's inferred field and role, in chat only — never page body | A page states what sources state, for everyone |

## Before you start

1. Run `node scripts/doctor.mjs --require-sources`. No registered repo → stop and point to `aik-ingest`.
2. **Scope:** `node scripts/learn.mjs scope [repo ...]`. No repo names → every `type: repo` source in the manifest. A name that is not ingested or has no clone in `.aik/local.yaml` → stop with the ingest/locate hint from the command.
3. **Reader:** run `node scripts/explore.mjs status` once. If a persona is recorded, use it; if none, infer the field and role from what the person said and the workspace, state the inference in ONE line so they can correct it, and do not ask again in the same session. No fixed list of roles.
4. **Workspace lock:** if any script prints that another aik command is writing to this workspace, stop and tell the person — do not retry or work around it.

## Per service

For each repo in scope, in order:

1. `node scripts/learn.mjs facts <repo> [--json]` — flat fact inventory (REST, messaging, storage, rules, libraries).
2. `node scripts/learn.mjs outline <repo> [--json]` — grouped sections: purpose/entry points, inbound REST and events, outbound clients and topics, schedulers, database tables with an **erDiagram** skeleton, suggested flow slugs, and `openQuestions`. Treat `resolved: false` as questions, not bullets.
3. Start from `templates/service.md`, an optional starting point whose sections are purpose and structure, inbound surface, end-to-end flows, outbound surface, schedulers and jobs, database, context, connections, business rules, code layout, documents versus code, open questions and evidence. Fill `kb/system/<repo>.md` with the sections the facts and outline support, in the order that serves the reader, and skip a section with nothing behind it instead of leaving it empty (a gap that matters is an open question).
4. **Main flow pages (catch-up):** for each row in `outline.suggestedFlows` you cover, copy `templates/service-flow.md` to `kb/flows/<repo>-<flow>.md`. Fill the sequence diagram (inbound API or consumed event → service logic → DB tables / topics / downstream REST), **Follow one request** table (`Step | What | Sample | Evidence`), and labelled samples. Link each from **End-to-end flows** (one cited line each).
5. **Database** (when the outline lists tables): paste the outline `erDiagramSkeleton` into a database section, then extend the table with column meanings from migrations/entities and cite every JpaRepository or SQL touchpoint.
6. **Inbound / outbound tables:** one row per resolved fact; for REST include validation (`rules/validation`, `@PreAuthorize`) and cited downstream calls where you can trace them in the same handler file — otherwise open question.
7. **Context diagram:** label every `==>`, `-->`, and `-.->` arrow. The **Connections** table under the legend must have one row per flowchart arrow (`From | To | Type | What | Evidence`), with node labels matching the diagram.
8. **Samples (flow pages):** label `**real**` or `**derived from the class, not observed**` directly above each JSON/YAML sample block. None in the sources → open question; **never invent** a payload. No secrets or personal data in samples or pages.
9. **Doc versus code:** a rule or flow in an ingested document with no code anchor, or one that contradicts code → `node scripts/findings.mjs new ...` as in `/aik-explore` (both sides cited).
10. Run `node scripts/learn.mjs check` on `kb/system/<repo>.md` and each `kb/flows/<repo>-*.md` you wrote — exit 0 before you treat their citations, diagrams and samples as valid. It does not require any section or order.
11. **Stop.** Say what you wrote and ask the person to type **`continue`** for the next service (unless they asked for one service only).

**One repo in scope:** write service page(s) only; do **not** create or update `kb/system/service-map.md`.

## Service map (two or more repos)

When scope has two or more repos:

1. `node scripts/learn.mjs edges [repo ...] [--json]`.
2. Fill `kb/system/service-map.md` from `templates/service-map.md`.
3. Draw **only** edges with `status: matched`. Solid = REST; dotted = Kafka/MQ; thick = database or cache; topic/queue = `[["Kafka: <topic>"]]` with `producer -.->|"publishes"| topic` and `topic -.->|"consumes"| consumer`; datastore = `[("Postgres: <name>")]`. Put the legend **directly under** each diagram, copied verbatim from the template: `Legend: solid arrow = REST; dotted arrow = Kafka/MQ; thick arrow = database or cache.`
4. **Who talks to whom:** one table row per flowchart arrow; `From` and `To` equal the node labels; each row has a defined footnote in Evidence.
5. List `unmatched` / `unresolved` / `ambiguous` in **Not drawn** as questions — not on the diagram.
6. Above 12 nodes: one overview diagram plus one per domain (still ≤12 nodes each).
7. `node scripts/learn.mjs check kb/system/service-map.md` — exit 0.

## Write-back and verification

- Extend the page that already covers the service instead of creating a second one.
- A page states only what a source states — cite with `node scripts/cite.mjs code <source-id> <path> --lines a-b` and copy the quoted line verbatim.
- Add a line under `## Unreleased` in `CHANGELOG.md` for each page you add or change.
- After each page's **last edit**, run `node scripts/learn.mjs check` on it, then have a **separate** agent run `/aik-verify` once on that page. If you cannot start a separate agent, say so and leave the page unverified; never verify your own prose.

## With `/aik-onboard` (inventory-driven depth)

When `/aik-onboard` builds **depth** service pages, use `templates/service-depth.md` (`layer: depth`) as a starting point — sections the sources support, several diagrams (≤12 nodes each), **Not covered yet** for inventory gaps. Skim pages from onboarding use `templates/page.md` or `templates/start-here.md` (one diagram, ~five minutes). The same **Scripts find; you describe** rule applies; inventory tables and README citations fill gaps when Spring facts are absent.

## Limits (first version)

- **Spring profile only** — other stacks appear as open questions until a profile exists.
- **Static reading only** — runtime-built topics, reflection, and dynamic routing show up as unresolved facts or open questions; do not guess names.

## Finish

As `/aik-onboard` and `/aik-explore` do:

- `node scripts/sync-status.mjs`, `node scripts/build-index.mjs`, `node scripts/lint-kb.mjs`.
- Offer a branch and commit; **do not push** or open a PR unless asked.
- **Never** run `node scripts/review.mjs` or mark human-reviewed.

Publishing unchanged: **`/aik-publish`** when the team wants a preview or copy.