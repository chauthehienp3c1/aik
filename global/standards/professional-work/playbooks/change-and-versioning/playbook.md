# Change and versioning playbook

For a new version, update, amendment or material revision to something that already exists, and for managing versions, change records (CRs), decision records, scope history and traceability. Read `../../standard.md` first; the always-applied rule still governs non-negotiables. Engineering backlog shape, Features, Stories and acceptance criteria are in `../engineering-artifacts/playbook.md` — link there instead of restating. New product or greenfield design reads `../design-and-build/playbook.md` first.

## 1. Scope and when to use it

Use this playbook when the task changes approved or draft-controlled material: designs, policies, procedures, requirements sets, operating guides, or linked delivery items. Use it when the user asks for a delta, impact analysis, change record, version bump, revision summary or history that must stay auditable.

Skip it for a brand-new artefact with no baseline, a code-only local edit governed by project conventions (see the always-applied rule), or a pull-request review (`../code-review/playbook.md`).

## 2. Baseline first

Before writing the target state:

1. Name the authoritative artefact, its version or revision, status (Draft, Proposed, Approved, Published, Effective, Superseded) and where it lives (repository path, wiki page, record ID).
2. Read enough of that baseline to describe current behaviour, rules and interfaces that the change touches.
3. Note related CRs, decisions, Features and Stories already linked to the same scope.
4. If the baseline is missing, incomplete or conflicting, say so and list what blocks a controlled update. Do not invent current behaviour from model memory.

The newest file in a folder is not automatically the approved baseline.

## 3. Delta labels

Classify each material item with exactly one of these labels:

| Label | Meaning |
|---|---|
| **NEW** | Does not exist in the baseline |
| **CHANGED** | Existing content or behaviour is modified |
| **REMOVED** | Intentionally discontinued |
| **UNCHANGED** | Verified as retained (regression still applies) |
| **IMPACTED** | Affected indirectly; may need review or test |
| **OPEN** | Evidence or decision is missing |

**Proposed**, **Approved** and **Draft** are status words, not delta labels. **Verify** is a qualifier on UNCHANGED or IMPACTED (for example "UNCHANGED — verify at regression"), not a seventh label.

Do not present unchanged scope as new work.

## 4. Impact and gap analysis

Compare baseline and target like a practitioner in the field: business or operational outcome, users, process steps, data and interfaces, controls and compliance, operations and support, downstream consumers, migration and compatibility, test and release, training and communications. Mark each dimension **Impacted**, **Not impacted** or **Unknown** with a one-line rationale when material.

Scale depth to change size (see `../engineering-artifacts/playbook.md` section 1 for Small / Medium / Large).

## 5. Writing around the delta

Lead with what changes and why. State changed behaviour and consequences. For **UNCHANGED** sections, link to the baseline section or heading instead of copying it. When a full replacement document is required, mark each section's label in a summary table and supply a short change synopsis at the top.

A small change should produce a small change document.

## 6. Versioning

**Version** answers "which revision?" **Status** answers "what authority does this revision have?" Do not mark a draft as Approved because it appears on the main branch or current wiki page.

Use a scheme the organisation agrees (`vMAJOR.MINOR`, `Rev C`, effective date, release tag — pick one and stay consistent). A MAJOR-version increment signals a material change to purpose, operating model, obligations or structure; MINOR signals a bounded update; editorial fixes may be logged without a MINOR increment if local policy allows.

On approval or another governance milestone, capture a point-in-time snapshot (Git tag or protected commit, Confluence export or page version, or the platform's controlled revision). The human-readable CR still explains *why* the snapshot exists.

Never edit an old approved CR to rewrite history. Append a dated correction, link the superseding record and preserve audit needs per retention policy.

## 7. Records

| Record | Purpose |
|---|---|
| **Change record (CR)** | One durable explanation per meaningful change: request, baseline, delta, impact, decisions, delivery links, verification |
| **Decision record (ADR)** | Rationale for a material choice; links to one or more CRs |
| **Scope ledger** | Rows showing baseline scope, requested delta, label, decision and delivery reference — how scope evolves over time |
| **Change register** | Index of CRs with status and links — not a substitute for CR bodies |

Corrections are append-only. Rejected, deferred and withdrawn requests stay visible when governance requires it.

Templates: `samples/templates.md`.

## 8. Lifecycle

Typical flow: request → register CR and baseline → clarify outcome → assess impact → options and risks → authority decision → update design/requirements and delivery breakdown → consistency review → implement, test, release → verify and close CR.

Steps may combine for low risk. **Changes found during build** get their own CR or a dated scope amendment on the governing CR — do not silently expand approved scope. **Emergency changes** still record baseline, what was done, who authorised it and follow-up verification; backfill the CR when the incident allows.

## 9. Rules for an AI editing controlled documents

1. Never overwrite an approved baseline in place with unapproved text — use Draft / Proposed status or a branch until authority is known.
2. Never invent a CR ID, ADR ID, approval, owner, date or test evidence; follow the project's ID convention or ask.
3. Produce a diff mindset: baseline summary, delta table, then only the sections that change unless a full replacement is explicitly required.
4. Humans keep approval authority; silence, a chat suggestion or a draft merge is not approval.
5. When expanding scope on an existing CR, append a scope amendment or open a linked CR; preserve the original commitment (`samples/templates.md`).

Feature and Story edits follow `../engineering-artifacts/playbook.md` sections 8–10; link delivery items to the CR.

## 10. Confluence vs Git / Markdown

**Confluence (or similar):** separate current approved design, change register, decision log and archive of superseded baselines. The current page states today's approved behaviour; history lives in CRs and register rows, not in repeated paste of old text.

**Git / Markdown:** authoritative text in versioned files; CR and ADR in `docs/` or the team's change folder; use branches or drafts for proposed edits; tag or release for approved snapshots. Link CR IDs in commit messages and PR descriptions when the project does.

## 11. Output for a change task

Scale to size:

| Size | Typical output |
|---|---|
| Small | Short change note: baseline pointer, delta table, impact one-liners, open items |
| Medium | CR sections 1–5 plus updated design sections and delivery links |
| Large | Full CR, ADR if needed, scope ledger update, revised diagrams, backlog impact summary |

Default package when not narrowed: (1) baseline found, (2) delta table, (3) impact summary, (4) open decisions, (5) proposed record or section updates.

## 12. Self-check

- Can a reader see what changed, what stayed the same, why, what is impacted and what is still open?
- Is every **UNCHANGED** claim either linked to baseline or marked for verification?
- Are status words separate from delta labels?
- Would deleting any paragraph lose information someone needs to act? If not, remove it (same deletion test as the engineering playbook section 16).

## 13. Samples

| Sample | Shows |
|---|---|
| `samples/minor-change.md` | External reference on payment search: baseline, CR, diagrams, delta ledger, delivery links |
| `samples/major-change.md` | Timeout and unresolved payment outcome: scope evolution, ADR, version history |
| `samples/portfolio.md` | Multi-project hierarchy, cross-project CR, Confluence and Git examples |
| `samples/templates.md` | CR, ADR, scope amendment, design revision summary |

All samples are fictional and illustrative. IDs and dates are invented for training.