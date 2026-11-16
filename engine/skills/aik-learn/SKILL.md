---
name: aik-learn
description: Builds cited catch-up pages per registered code service from static facts (REST, messaging, storage) and, when several repos are in scope, a service map. The agent writes prose only over script output; unresolved edges become open questions. Use when a member wants service pages or a map after sources are ingested, or runs /aik-learn.
disable-model-invocation: true
---

# Aik learn

Someone needs **short, true** pages about what each service does and how services connect. Scripts read the registered clones and list facts and edges; **you write plain prose and diagrams only on top of that output**. `AGENTS.md` governs citations, diagrams, samples, and review.

**Scripts find; you describe.** Every sentence about the team's system needs a footnote from `node scripts/cite.mjs`. A fact with `resolved: false`, or an edge that is `unmatched`, `unresolved`, or `ambiguous`, is **not** drawn and **not** stated as truth — it becomes a row on `kb/open-questions.md` (or the template's "Not drawn" table on the map).

## Budgets

| What | Budget | Why |
|---|---|---|
| Sentences | Short; about two screens per page, then link deeper | New joiners skim first |
| Diagrams | One flowchart per context section; one sequence for the main flow; map obeys the 12-node cap | `learn.mjs check` and lint-kb enforce coverage |
| Services | One `kb/system/<repo>.md` at a time; **stop** and say `continue` before the next | Same pause pattern as `/aik-onboard` |
| Depth `catch-up` (default) | What it does, IO/storage table, context diagram, one main flow, rules surface, layout, doc-vs-code, open questions | Enough to orient |
| Depth `deep` | Everything in catch-up **plus** every traced flow, transactions, error/retry paths, cache invalidation, full rules list | Reuses catch-up pages — extend in place |
| Role | Changes **reading order** via `roles/<role>.md` only — never page body | Roles link, they do not restate |

## Before you start

1. Run `node scripts/doctor.mjs --require-sources`. No registered repo → stop and point to `aik-ingest`.
2. **Scope:** `node scripts/learn.mjs scope [repo ...]`. No repo names → every `type: repo` source in the manifest. A name that is not ingested or has no clone in `.aik/local.yaml` → stop with the ingest/locate hint from the command.
3. **Role (optional):** `--role <id>` only affects which `roles/<role>.md` you mention after pages exist; it does not change facts.

## Per service

For each repo in scope, in order:

1. `node scripts/learn.mjs facts <repo> [--json]` — inventory REST, messaging, storage, rules, libraries. Treat `resolved: false` as questions, not bullets.
2. Open `templates/service.md`. Fill `kb/system/<repo>.md` in the **fixed section order** of that template (What it does → Input/output/storage → Context → Main flow → Business rules → Code layout → Documents versus code → Open questions → Evidence).
3. **Samples:** label `**real**` or `**derived from the class, not observed**` directly above each JSON/YAML sample block. None in the sources → open question; **never invent** a payload. No secrets or personal data in samples or pages.
4. **Doc versus code:** a rule or flow in an ingested document with no code anchor, or one that contradicts code → `node scripts/findings.mjs new ...` as in `/aik-explore` (both sides cited).
5. Run `node scripts/learn.mjs check kb/system/<repo>.md` — exit 0 before you treat the page as structurally valid.
6. **Stop.** Say what you wrote and ask the person to type **`continue`** for the next service (unless they asked for one service only).

## Service map (two or more repos)

When scope has two or more repos:

1. `node scripts/learn.mjs edges [repo ...] [--json]`.
2. Fill `kb/system/service-map.md` from `templates/service-map.md`.
3. Draw **only** edges with `status: matched`. Solid = REST; dotted = Kafka/MQ; thick = database or cache; topic/queue = double border; datastore = cylinder. Put the legend **directly under** each diagram: `Legend: solid arrow = REST; dotted arrow = Kafka/MQ; thick arrow = database or cache.`
4. List `unmatched` / `unresolved` / `ambiguous` in **Not drawn** as questions — not on the diagram.
5. Above 12 nodes: one overview diagram plus one per domain (still ≤12 nodes each).
6. `node scripts/learn.mjs check kb/system/service-map.md` — exit 0.

## Gates before you offer changes

1. `learn.mjs check` exit 0 on every page you touched.
2. `/aik-verify` by a **separate** agent on each page (you do not verify your own prose).
3. `node scripts/lint-kb.mjs` — fix citations and diagram findings.

## Write-back (section 4 of `/aik-ask`)

When you add answers from chat, follow the `aik-ask` skill: cited statements only, same footnote rules.

## Limits (first version)

- **Spring profile only** — other stacks appear as open questions until a profile exists.
- **Static reading only** — runtime-built topics, reflection, and dynamic routing show up as unresolved facts or open questions; do not guess names.

## Finish

As `/aik-onboard` and `/aik-explore` do:

- `node scripts/sync-status.mjs`, `node scripts/build-index.mjs`, `node scripts/lint-kb.mjs`.
- A line under `## Unreleased` in `CHANGELOG.md` for each page added or changed.
- Offer a branch and commit; **do not push** or open a PR unless asked.
- **Never** run `node scripts/review.mjs` or mark human-reviewed.

Publishing unchanged: **`/aik-publish`** when the team wants a preview or copy.