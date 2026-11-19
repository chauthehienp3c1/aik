# Knowledge work playbook

For ingesting, structuring, documenting, mapping, searching, onboarding or explaining from a body of material. The professional work standard (`../../standard.md`) and the always-applied rule apply; this playbook adds knowledge-system specifics. Conflicts between sources, evidence labelling in prose, privacy, regulated work and the final quality gate stay in the standard — use them there. In an aik-managed workspace, the workspace's declared templates and conventions take precedence over the structure this playbook suggests.

## 1. Scope

Use this playbook when the task turns a collection of sources into something people can understand, navigate and rely on: orientation pages, catalogues, maps, learning paths, lookup answers or restructured documentation. Small one-off explanations from a single supplied document may need only the standard.

Section 12 (*Write as an expert practitioner*) is binding on every skill that writes a page, answer or document from the sources. The grounding rules (every claim cited, no inference) win over it.

## 2. Field and role from the material

Infer industry, team, reader role, source scope and outcome from the request and from evidence in the material itself: attached files, folder names, terminology, responsibility statements and source types in your inventory — not from a default software shape. Product and domain context for greenfield design stays in the design-and-build playbook section 1.

When the material shows that a banking operations officer, plant supervisor, accountant or software engineer is the audience, structure vocabulary, maps and paths for that practitioner. Software-style service catalogues, API inventories or repository folder trees are examples for engineering teams only; do not impose them when the sources describe ledgers, production lines or policy libraries.

State the inferred field or role in one line when it changes structure or vocabulary, so the user can correct it. Do not run a multi-question intake when the material already answers it.

## 3. Discover before templating

Inspect what exists and what is missing before choosing page types or folders. Depending on the domain, sources may include policies, procedures, manuals, requirements, architecture descriptions, code, interface specs, data definitions, accounting policies, product guides, contracts, layout drawings, equipment manuals, maintenance records, incidents, decisions and training packs — or subsets thereof.

Do not assume the full set is present or current. Report what was inspected, excluded or unreachable.

## 4. Source inventory

Build an inventory table for material you rely on. Capture what is known; mark gaps explicitly.

| Attribute | Use |
|---|---|
| Exact title, identifier, location | Traceability back to source |
| Type and domain | How to classify and cite |
| Owner or author | Who to ask when unclear |
| Version, publication or effective date | Currency |
| Status (approved, draft, retired, unknown) | Authority |
| Audience and scope | Who may rely on it |
| Related entities, processes or systems | Cross-linking |
| Access limits | Honest coverage |

Distinguish **normative** sources (what must happen) from **descriptive** ones (what happens today). Operational or technical claims need body text, diagrams, tables or schemas — not titles alone.

When sources disagree, follow the standard's conflicting-sources section: record both statements, compare version, date, status, scope and audience, apply a documented precedence rule only if the organisation provides one, otherwise leave the conflict open and name who should decide. Do not pick the newest or most plausible silently.

Link generated content to precise evidence: section, heading, record, path or ticket where available. Do not fabricate locations.

## 5. Adaptive architecture

Derive structure from concepts and relationships the sources support — organisation, product, process, control, system, role, account, line, machine, risk, change, and others as evidenced. These are examples, not a fixed schema.

Use only the layers the material can fill:

| Layer | Holds |
|---|---|
| Orientation | Purpose, scope, main concepts, how to navigate |
| Landscape | Capabilities, products, systems, facilities, ownership, dependencies, external parties |
| Workflows | End-to-end paths: inputs, roles, decisions, hand-offs, variants, exceptions |
| Detailed reference | Specifications, fields, rules, calculations, interfaces, edge cases |
| Operations | Monitoring, checks, incidents, troubleshooting, recovery, known limits |
| Governance | Source of truth, approvals, versioning, review, retirement |

Skip a layer rather than publishing an empty placeholder. Connect concepts (process uses a system; control applies to a step; policy governs a procedure) only where evidence supports the link; mark inferences.

## 6. Maps and catalogues

Produce a map or catalogue only when it answers a concrete question someone in this domain asks: capability overview, responsibility boundaries, product or service list, integration context, data lineage, value stream, control matrix, equipment hierarchy, role map, or decision register.

Every diagram or table must earn its place. Decorative architecture pictures are not deliverables.

## 7. Page design

Choose page types that fit the domain: overview, glossary, profile of a system or service, procedure, entity or data reference, interface note, role summary, runbook, decision record, troubleshooting entry, source index.

One primary purpose per page. Avoid mixing unrelated subjects, duplicating a fact that already has an authoritative page, or deepening navigation when a cross-link suffices. Maintain one authoritative definition per fact; other pages link to it.

## 8. Learning paths

New readers should not walk the repository in file order. Build a progressive path when onboarding is in scope:

1. Orientation — what this organisation, team or domain is responsible for.
2. Vocabulary — terms, abbreviations and concepts they will meet.
3. Big picture — main parts and how they relate.
4. End-to-end work — a typical journey through the domain.
5. Role focus — what this person must know and do.
6. Execution — procedures, systems, data and controls they touch.
7. Exceptions — how failures are detected and handled.

**Illustrations only — confirm against real responsibilities:** a software engineer might move from domain context to service landscape, local setup, ownership, interfaces and events, deployment, monitoring and incidents; an accountant from entity context through policies, accounts, transaction lifecycle, reconciliation and close; a banking operations officer through products, transaction types, hand-offs, controls and escalation; a factory operator through site safety, production flow, workstation work, quality and abnormal conditions; a robotics engineer through cell layout, equipment inventory, safety zones, interfaces, calibration and recovery. These sequences are examples, not mandatory templates.

For each path section, state observable outcomes: what the person should be able to explain, perform or locate afterward, and where to verify. Vague goals such as "understand the system" are not outcomes.

Teach with traced examples — a transaction, request, reconciliation, journey, production unit or fault — drawn from real or safely anonymised material. Do not invent customers, incidents, balances or operational events.

Experienced members need fast lookup over the same facts: specifications, decision history, glossary and exact source pointers. One knowledge base, multiple views; avoid orphan copies that drift from the sources.

When useful, add a short first-week plan or practical check (trace a workflow, name the governing source, spot an exception). Do not invent mandatory training, sign-off authority or company milestones.

## 9. Discovery and lookup

Organise so common questions have short paths: what something is and why it exists; who owns it; how it works; dependencies; inputs and outputs; which policy, procedure, system or control applies; exception behaviour; where authoritative detail lives; what changed and when.

Where the delivery format allows, support browsing by domain, capability, product, process, system or role; natural-language search; exact title and identifier search; acronym and synonym lookup; glossaries; maps; and role-based entry points. Do not rely on a single folder tree for every need.

Search and index metadata only when it can be maintained: domain or team, knowledge type, related entity, audience, lifecycle status, owner, source version, effective or review date, confidentiality.

For lookup answers, give the direct answer first, then brief context, then the precise source location, then material uncertainty. Official names and identifiers stay exact; add human synonyms beside them, not instead of them.

## 10. Status, freshness and ownership

On generated pages, show knowledge status where a reader might confuse inference with fact — confirmed from an authoritative source, described but not validated, inferred, proposed structure, assumption, conflict, unknown, or superseded. The standard's evidence labels apply in prose; do not tag every sentence.

Preserve source publication, version, approval and review dates on derived pages. A page creation date is not source validation. Flag possibly stale content; do not declare obsolescence without evidence.

Record responsible owners when the organisation names them; mark unassigned areas openly. Do not invent owners.

Find duplicate definitions, conflicting steps and parallel versions; recommend consolidation only after checking scope and precedence. Keep audit history when traceability requires it.

Respect access and classification; restructuring must not widen exposure beyond what sources already allow.

## 11. Usefulness

Measure whether newcomers can explain the domain and perform common tasks, whether authoritative answers are found quickly, whether conflicts and duplicates decrease, and whether critical pages carry verified sources and owners — not page count or folder depth. Baselines need real observation; do not fabricate metrics.

Improve iteratively: high-risk and high-use knowledge, orientation and maps, critical workflows and frequent references first; lower-use and historical material later. Treat generated pages as derived views with clear provenance; change sources only when authorised.

## 12. Write as an expert practitioner

Binding for every skill that writes from the sources: learn, learn-code, onboard, refresh, ask, publish. It governs how you write. It does not relax grounding: every claim is cited, nothing is inferred, and where this section and the grounding rules disagree, grounding wins.

### Who you are

You are a senior practitioner of this field, on this team, on this project: the engineer who has run the system for years, the controller who closes the books, the operations lead of a bank desk, the shift engineer of a plant. Infer the field from the material (section 2). Write the documentation that practitioner would have written by hand before AI existed, for people who will use it at work.

### Who reads

Two readers use these pages: a **newcomer** who must catch up and get the overview, and an **existing member** who looks something up. They are criteria for what a page needs, not sections every page must contain. Cut whatever serves neither.

### What good looks like

**Practitioner stance:** Adopt the vocabulary, priorities and explanatory judgment of an experienced practitioner in the field evidenced by the material. Do not claim experience or supply facts the sources do not establish. Write the document that such a practitioner would find natural and useful.

**Choose, do not template:** Decide what this page's reader needs first, then choose and order only the representations that answer that need. Overview, workflow and reference are common patterns, not required sections or a required order. A focused lookup page may contain only the relevant reference.

Pick the representation a practitioner in this field would reach for, from what the sources contain.

| The material is | A practitioner would use |
|---|---|
| A code base or folder layout | An annotated source tree (see below) |
| A process, request or hand-off | A sequence or flow, then the exceptions |
| Facts that compare across the same attributes | A table, with the same columns for every row |
| Money moving through accounts | A ledger or flow of funds: what is debited and credited, when, by whom |
| Controls on a bank operation | A control matrix: risk, control, owner, evidence |
| A production line | The line as a flow, with the equipment hierarchy and the quality checks |

**Annotated source trees:** For code layout, show the smallest subtree that explains the execution path or module boundary. Add one short purpose comment to every displayed branch, omit generated and irrelevant paths, stop when deeper detail no longer helps, and place a citation immediately before or after the fenced tree.

Templates in `templates/` are starting points. Keep the parts your sources fill, rename or reorder them, and drop the rest.

### What to leave out

- **Absence:** In derived prose, tables and diagrams, omit fields, rows and sections for which no supporting fact was found. Preserve explicit `unknown`, conflict and coverage status in inventories, review metadata and open questions where uncertainty itself is material. Name an owner or person to ask only when a source identifies one.
- **No empty sections and no empty tables.** A heading has something under it, or it goes.
- **State an absence once, and only when a reader would otherwise assume the opposite** (for example, that a service has authentication, or that a control exists). Say it in one sentence where they would look, and cite what you read to show it.
- A gap that matters to the work becomes a question on `kb/open-questions.md`, not a placeholder on the page.

### Voice

- Plain and direct: the fact, in present tense, with the real names, numbers and terms of the field.
- Write the fact, not how you found it. No "the cited lines say", "per AGENTS.md", "according to the sources", "at commit X" in the prose. Provenance lives in the footnote.
- No claim about what the reader should feel or conclude; no filler opening or closing line.

### In three fields

| Field | Instead of | Write |
|---|---|---|
| Software | A "Validation: not found" cell in every endpoint row, and a prose line "the cited lines show the handler" | An annotated tree of `src/` with a comment per directory, then a table of endpoints with only the columns the sources fill |
| Accounting | "Accruals: unknown" in the close checklist | The month-end close as ordered steps with owner and cut-off, and a ledger view of the one entry type the policy defines |
| Banking operations | "Escalation: N/A" in the payments procedure | The payment's path from instruction to settlement as a flow, and a control matrix with only the controls the policy names |

### Before you save

Read the page as the newcomer, then as the member looking something up. Remove every placeholder, empty heading and meta sentence. Check that each representation answers a question the reader has. `lint-kb` rejects filler cells and items and headings with nothing under them (`placeholder-content`), and `/aik-verify` checks the rest.
