# Role guides for stage 3

Pick the person's role, or each of their roles when they have several (do the "everyone" block once, and write a page two roles share once). Do the "everyone" block too. Each bullet names the page that should hold the finding (paths are
suggestions: reuse an existing page when one covers it). Every page: template from `templates/`, a footnote citation on every statement
(definitions in the evidence section at the bottom), one diagram at most on skim pages (~five minutes). **Depth** service pages (`templates/service-depth.md`, `layer: depth`): fixed sections, several diagrams allowed (≤12 nodes each), **Not covered yet** for inventory gaps. If the kb already has a page, update it instead of adding a second.

**What a guide asks you to find is not always something a page may say.** A page states only what a registered source states, with a citation (see
`AGENTS.md`, "Grounding"). So where a guide below asks for a count, a rate, a ranking, a comparison or a judgement (ownership concentration, CI failure rate,
"how consistent", "ranked by likelihood"), you may work it out and tell the person in chat, with the command that produced it so they can rerun it, but it does not go into a
`kb/` page unless a source states it. Where a guide asks what you could only reason out, it becomes a question on `kb/open-questions.md`. A page that is thinner but true beats a
rich page nobody can check.

Stop after each numbered chunk and let the person steer, unless `node scripts/onboard.mjs status` shows `pace continuous` — then keep going but still print the stage-end coverage report at each chunk boundary. `/aik-explore` reads these guides too: each numbered chunk is something a newcomer in that role needs, and it turns the chunks whose pages are still placeholders into questions.

## Everyone

- `kb/start-here.md`, the glossary (`kb/glossary.md`), the system map (`kb/system/map.md`), who owns what, and recent activity (`kb/current/overview.md` titled **Recent changes** unless a source states priorities).
- **Who owns what** (`kb/system/ownership.md`): cite a CODEOWNERS file or the repo snapshot's commit list for the names it shows. Counts from `git shortlog -sn --since=1.year -- <path>` and PR reviewers per area
  are for the conversation (give the command), not for a page, unless the snapshot or another source contains them. Names come from history, never from guesses. A commit author without CODEOWNERS is reported as an open question ("Who owns X?"), not as ownership.
- **Recent changes**: last 60-90 days of commits, PRs and tickets (cited); do not label merged PR titles as "priorities" unless a leadership or planning source uses that word.
- **Depth**: one `kb/system/<repo>.md` per registered code repo (inventory-driven); see `templates/service-depth.md` and `/aik-learn` when Spring facts exist.

## Developer

1. **Local setup, run, test, deploy**: find the real commands in README/Makefile/scripts/CI. **Verify the local commands by running
   them where possible** and tell the person what worked and what failed. The page states the commands as the README, scripts or CI define them (cited);
   what happened when you ran them is a conversation fact, not a page fact. Explain how deployment works by
   reading the CI/deploy definitions (cited); **never deploy or touch shared environments**. -> `kb/delivery/local-setup.md`, `kb/delivery/release.md`.
2. **Code layout and where changes go**: what each top-level directory is for, and which directories a new endpoint / screen / job /
   migration / config change would touch. -> `kb/system/code-layout.md`.
3. **One real request traced end to end** with file references at each hop (entry point, validation, business logic, persistence,
   outbound calls, response). Pick a request that matters to the product. -> `kb/flows/<name>.md` (`sequenceDiagram`).
4. **Conventions the code actually follows**, one exemplar file each (error handling, logging, tests, naming, dependency injection,
   API shape), each cited to the lines of the exemplar. Do not claim a pattern is "the majority" or "usual": cite the example and say it is an example. Where a
   style guide and the example differ, file a finding with both sides cited (`node scripts/findings.mjs new`).
   -> `kb/delivery/conventions.md`.
5. **How a change gets from branch to production**: branch naming, review rules, CI stages, environments, approvals, rollout and rollback.
   -> `kb/delivery/release.md`.
6. **Gotchas**, limited to what a source states: reverts and hotfixes in the commit list, TODO/FIXME comments, known-issue docs, skipped tests (each cited). Churn counts and "flaky"
   judgements are for the conversation. -> `kb/risks-and-debt.md`.

## Tech lead

1. **Architecture and boundaries**, including where the real structure differs from the diagrams: draw the system from code (imports,
   deployment config, service-to-service calls), then compare with documented diagrams and file each difference as a finding (`node scripts/findings.mjs new`, both sides cited).
   -> `kb/system/map.md`, `kb/system/<component>.md`.
2. **Key decisions and rationale**, only as recorded: what the code shows, and what a decision record, ADR, PR description or transcript says about why (attributed, with a quote).
   Where no source records the reason, the page says "no record of the reason was found" and the confirming question goes on `kb/open-questions.md` with a person to ask: do not reconstruct a
   rationale from code and history, even a likely one. One page per decision. -> `kb/decisions/NNNN-<slug>.md` (`templates/decision.md`).
3. **Ownership** as sources state it (CODEOWNERS, the commit list in the repo snapshot, PR authors and reviewers in a `github-pr` source), each cited. Concentration ("one person wrote most of it") is a count: give it in the conversation
   with the command. -> `kb/system/ownership.md`.
4. **Delivery health** from what the definitions say: tags, release workflows, CI stages and which tests exist for the areas in question, each cited. Failure rates and coverage judgements are for the conversation.
   -> `kb/delivery/health.md`.
5. **Incidents and fixes**: from hotfix PRs, reverts and postmortem docs (check them against code), each cited. -> `kb/risks-and-debt.md`.
6. **Work in flight**: open PRs, active branches, in-progress tickets, each cited to the `github-pr` source or ticket export. -> `kb/current/in-flight.md`.
7. **Debt and risk**: list the items a source states (TODO/FIXME, known-issue docs, reverts, skipped tests), each cited. Do not rank them by likelihood or timing: that is a judgement. If the person wants a ranking,
   give it in the conversation and say it is your opinion; the team can add its own ranking to the page with its own criteria. -> `kb/risks-and-debt.md`.

## BA or product

Plain language, no code in the text, but keep the source references (in `## Evidence`) so engineers can check you.

1. **Domain glossary**: the business terms as the system uses them, and where a term means two things. -> `kb/glossary.md`.
2. **Business processes, step by step, with actors and rules**: who does what, in what order, what decides the outcome.
   -> `kb/domain/<process>.md` (`flowchart`, or `stateDiagram-v2` for a status lifecycle).
3. **Business rules as implemented**, and where they differ from the requirements or docs (file a finding).
   -> `kb/domain/business-rules.md` (a table: rule, where implemented; a mismatch with the requirements is a finding with both sides cited).
4. **User roles and permissions**: who can do what, as the code enforces it. -> `kb/domain/roles-and-permissions.md`.
5. **What is built, partly built, and only planned**: cross-check tickets/backlog against code and feature flags.
   -> `kb/domain/built-vs-planned.md` (a table: item, what the ticket/doc says, what the code shows; each cell cited).
6. **Open questions for stakeholders**: decisions that need a business answer, with who could answer. -> `kb/open-questions.md`.

## Designer

1. **User-facing surfaces and main journeys as implemented**: screens/pages/emails/notifications, and the main paths between them,
   from routes and components. -> `kb/flows/<journey>.md`.
2. **The design system in practice**: the components, tokens and theming files that exist, each cited. How often a component is used, or how consistent the styling is, are counts and judgements:
   for the conversation. -> `kb/system/design-system.md`.
3. **States handled or missing**: for each main surface, which of empty / loading / error / permission-denied / offline are handled
   (a table: surface x state, each cell citing the code that handles it; a state with no handling code is a question, not a cell saying "missing"). -> `kb/system/ui-states.md`.
4. **Where implementation differs from the design source** (Figma or similar, when accessible): file a finding.
5. **Accessibility and responsive behaviour**, as far as code shows (labels, roles, focus handling, breakpoints). Say plainly that code
   alone cannot confirm actual accessibility. -> `kb/system/accessibility.md`.
6. **How design work reaches engineering**: handoff process, who reviews UI changes, where specs live. -> `kb/delivery/design-handoff.md`.

## QA

Same spirit: what a tester needs in the first weeks, verified rather than assumed.

1. **Test strategy as practised**: which kinds of tests exist (unit, integration, end-to-end), where they live, how they run in CI,
   what they actually cover. -> `kb/delivery/test-strategy.md`.
2. **Environments and test data**: which environments exist, how to get access (describe the process; never copy credentials), how
   test data is created, what is shared and what is isolated. -> `kb/delivery/environments-and-data.md`.
3. **What the tests cover**: which test files exist for which areas, each cited. "Little or no coverage" is an absence: put it to the person in conversation, and as a question if it matters. -> `kb/risks-and-debt.md`.
4. **Flaky or high-risk areas** only as sources state them: reverts and hotfixes in the commit list, skipped tests, known-issue docs, each cited. -> `kb/risks-and-debt.md`.
5. **How defects flow**: where they are reported, triaged, fixed, verified, released; who decides severity. -> `kb/delivery/defect-flow.md`.
6. **Acceptance and business rules to test against**, linking to the domain pages. -> link to `kb/domain/`.

## Solution designer (or architect)

Someone who designs how a change fits the existing system and has to get boundaries, contracts and dependencies right before anything is built. Start from the system map and the integrations, then the decisions already made.

1. **Boundaries and integrations**: what is inside the system and what is outside it. For each external system or neighbouring service: the direction of the call, the protocol or queue, and the file in the code that shows it (client, config, deployment definition). Who owns each side only if a source says (CODEOWNERS, a doc, a PR). -> `kb/system/map.md`, `kb/system/integrations.md`.
2. **Data and contracts**: the main entities and where each is defined; the API specs, schemas and message shapes that other systems consume (an OpenAPI file, a schema folder, the payload a queue carries), each cited to the file. A contract that exists only in a document, with no schema in the code, is stated as documented-only. -> `kb/system/data-and-contracts.md` (`erDiagram` for data).
3. **Key decisions and where they are recorded**: for each significant decision the code shows (a queue instead of a direct call, an auth scheme, a storage choice), the decision record, ADR, PR description or transcript that records why (attributed, quoted). No record found: say so and put the confirming question on `kb/open-questions.md` with a person to ask; never reconstruct a rationale. One page per decision. -> `kb/decisions/NNNN-<slug>.md` (`templates/decision.md`).
4. **Dependencies on other teams and systems**: which other teams or services this system calls or is called by, as imports, deployment config, CODEOWNERS or PR reviewers from other teams show, and who to ask about each (from history, never guessed). -> `kb/system/dependencies.md`.
5. **Where design documents and the code disagree**: take each design or architecture document, pick the checkable claims (components, flows, protocols, limits, retries, statuses) and check them in the code. File each difference as a finding with both sides cited (`node scripts/findings.mjs new`); a person decides which side is wrong. -> `kb/doc-vs-code.md` (generated).
6. **Constraints as stated, and design work in flight**: limits, timeouts, retries, auth and deployment targets as config and code state them (cited); what the sources do not state becomes a question. Open pull requests and design notes (`work/`) that touch the boundaries above. -> `kb/system/constraints.md`, `kb/current/in-flight.md`.

## Product owner

Someone who owns the backlog, writes and prioritises stories, and needs acceptance criteria, scope, priorities and domain rules grounded in what the sources state. Plain language in conversation where the guide asks for product-facing text; every kb page keeps citations in its evidence section.

1. **Backlog and priorities as sources state them**: open work items, in-progress tickets, and recent commits or pull requests that show what the team is doing now, each cited and marked by source kind. -> `kb/current/overview.md`, `kb/current/in-flight.md`.
2. **Stories, epics and acceptance criteria as written**: work artifacts under `work/` (stories, features, epics) and ticket exports, with scope and acceptance-criteria sections cited from the artifact or export file. -> `work/README.md` (orientation to artifacts), `kb/domain/built-vs-planned.md`.
3. **Scope: in flight, built and planned**: cross-check tickets, `work/` artifacts and what the code or feature flags show. -> `kb/domain/built-vs-planned.md`.
4. **Domain rules the product must honour**, as implemented and as documented; a mismatch with requirements is a finding. -> `kb/domain/business-rules.md`, `kb/glossary.md`.
5. **Open product decisions**: questions that need a product or stakeholder answer, with who could answer. -> `kb/open-questions.md`.
6. **Where requirements and implementation differ** (for scope conversations). -> `kb/doc-vs-code.md` (generated).

## Stakeholder

Someone who needs a high-level picture of the team, the system, progress and risk without code-level detail: orientation, the system map as sources describe it, glossary, progress signals and open decisions. There is no separate roadmap store in the engine; roadmap-like signals come from `kb/current/`, release tags, ticket exports and `github-pr` sources only, as cited.

1. **Orientation and vocabulary**: what the system is for, in plain language, and the terms stakeholders use. -> `kb/orientation.md`, `kb/glossary.md`.
2. **System map at a high level**: what the main parts are and how they connect, as diagrams and overview pages state (not file-level layout). -> `kb/system/map.md`.
3. **Progress and roadmap signals**: what is in flight, recent releases or tags, and stated priorities from commit history, pull requests, tickets or `kb/current/` pages, each cited; do not state a roadmap the sources do not record. -> `kb/current/overview.md`, `kb/current/in-flight.md`, `kb/delivery/release.md` (how releases are tagged and named, not deploy commands).
4. **Decisions that affect direction**: recorded decisions and rationale where sources exist. -> `kb/decisions/overview.md`.
5. **Risks, debt and disagreements**: risks as sources state them; where documents and code disagree. -> `kb/risks-and-debt.md`, `kb/doc-vs-code.md` (generated).
6. **Open questions and ownership**: who owns which areas, and what is still unknown. -> `kb/system/ownership.md`, `kb/open-questions.md`.

## Engineering manager

Someone who answers for a team's delivery and people, and needs to know what the team owns, how work reaches production and what is at risk, without reading the code. Start from ownership and delivery, then what is in flight.

1. **What the team owns and who to ask**: the repositories, services and areas, as CODEOWNERS, the repo snapshots and PR authors and reviewers show, each cited. Names come from those sources, never from guesses. -> `kb/system/ownership.md`.
2. **How work reaches production**: release and CI definitions, tags, environments as the files define them (cited); never deploy or touch shared environments. -> `kb/delivery/release.md`, `kb/delivery/health.md`.
3. **Work in flight**: open PRs, active branches and in-progress tickets, each cited to the `github-pr` source or the ticket export. -> `kb/current/in-flight.md`.
4. **Risk and debt as the sources state it**: TODO/FIXME, known-issue docs, reverts, skipped tests, incident and postmortem notes. Do not rank them: a ranking is a judgement for the conversation. -> `kb/risks-and-debt.md`.
5. **Dependencies on other teams**: who the team calls or is called by, and who to ask, as imports, deployment config, CODEOWNERS and PR reviewers show. -> `kb/system/dependencies.md`.
6. **Where documents and code disagree**, as findings with both sides cited. -> `kb/doc-vs-code.md` (generated).

## Other roles

Ask: *what decisions will you need to make in your first month?* Then work back: for each decision, what do they need to know, which
sources would tell them, and how reliable are those. Build the pages from that list, choosing the closest guide above for method.
Add the role to `aik.config.yaml` under `roles` (a lowercase id such as `data-analyst`) and create `roles/<role>.md`.

A role whose guide is above but is not in this workspace's `roles` list (a workspace made before the guide existed, for example `solution-designer`): add it to `roles` and create `roles/<role>.md` the same way, as a reading path of links into `kb/` in the order of the guide's chunks. Never overwrite an existing `roles/<role>.md`: it is the team's.

## General profile

When `knowledge.profile` is `general`, default roles are **owner**, **operator**, **reviewer**, **approver**, **analyst**, **newcomer**, and **other**. On intake, always offer **Other — describe your job**; add a custom role id to `roles:` and `roles/<role>.md` when they pick it.

Use `templates/policy.md`, `process.md`, `responsibilities.md`, and `obligations.md` for new pages. Do not use `service*.md` or `component.md` unless the workspace is switched to software profile.

### Everyone (general)

- `kb/start-here.md`, glossary, and current overview from cited sources (policies, process docs, tickets — not code repos unless registered).
- Depth: one page per major policy or process (`kb/policies/…`, `kb/process/…`) with citations.

### Owner / operator / analyst / newcomer

Follow the general "everyone" block first, then role-specific policy and process pages from the sources.

### Reviewer / approver

Policies, obligations, and decision records; cite only what each source states.

Repo inventory, `templates/service-depth.md`, and `/aik-learn` code catch-up are **when profile is software** only.
