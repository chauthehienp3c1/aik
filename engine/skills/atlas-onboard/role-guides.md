# Role guides for stage 3

Pick the person's role. Do the "everyone" block too. Each bullet names the page that should hold the finding (paths are
suggestions: reuse an existing page when one covers it). Every page: template from `templates/`, evidence labels, evidence section
at the bottom, one diagram at most. If the kb already has a page, update it instead of adding a second.

Stop after each numbered chunk and let the person steer.

## Everyone

- The glossary (`kb/glossary.md`), the system map (`kb/system/map.md`), who owns what, and current priorities (`kb/current/`).
- **Who owns what**: from `git shortlog -sn --since=1.year -- <path>` and PR reviewers per area. Describe knowledge concentration in
  plain terms ("most changes to `payments/` in the last year are by two people"). Names come from history, not guesses.
- **Current priorities**: from the last 60-90 days of commits and PRs and the ticket backlog; mark which is which.

## Developer

1. **Local setup, run, test, deploy**: find the real commands in README/Makefile/scripts/CI. **Verify the local commands by running
   them where possible**; record which worked, with what versions, and what failed and how it was fixed. Explain how deployment works by
   reading the CI/deploy definitions; **never deploy or touch shared environments**. -> `kb/delivery/local-setup.md`, `kb/delivery/release.md`.
2. **Code layout and where changes go**: what each top-level directory is for, and which directories a new endpoint / screen / job /
   migration / config change would touch. -> `kb/system/code-layout.md`.
3. **One real request traced end to end** with file references at each hop (entry point, validation, business logic, persistence,
   outbound calls, response). Pick a request that matters to the product. -> `kb/flows/<name>.md` (`sequenceDiagram`).
4. **Conventions the code actually follows**, one exemplar file each (error handling, logging, tests, naming, dependency injection,
   API shape). Observe the majority pattern in recent code, not the style guide; where they differ, note it in `kb/doc-vs-code.md`.
   -> `kb/delivery/conventions.md`.
5. **How a change gets from branch to production**: branch naming, review rules, CI stages, environments, approvals, rollout and rollback.
   -> `kb/delivery/release.md`.
6. **Gotchas**: fragile areas, high-churn files (`git log --since=90.days --name-only` counts), recent reverts and hotfixes
   (`git log --grep=revert -i`, hotfix branches), flaky tests. -> `kb/risks-and-debt.md`.

## Tech lead

1. **Architecture and boundaries**, including where the real structure differs from the diagrams: draw the system from code (imports,
   deployment config, service-to-service calls), then compare with documented diagrams and record differences in `kb/doc-vs-code.md`.
   -> `kb/system/map.md`, `kb/system/<component>.md`.
2. **Key decisions and rationale**, each marked *recorded* (a decision record, ADR or PR description says so) or *inferred* (you reasoned
   from code and history; say from what). One page per decision. -> `kb/decisions/NNNN-<slug>.md` (`templates/decision.md`).
3. **Ownership and knowledge concentration** from commit history (bus-factor style: areas where one person wrote most of the code).
   -> `kb/system/ownership.md`.
4. **Delivery health**: release cadence (tags, deploys), CI reliability (failure rate of recent runs if `gh` is available), test coverage
   *in practice* (what tests exist for the risky areas, not a coverage percentage alone). -> `kb/delivery/health.md`.
5. **Incidents and fixes**: from hotfix PRs, reverts, postmortem docs (check them against code). -> `kb/risks-and-debt.md`.
6. **Work in flight**: open PRs, active branches, in-progress tickets. -> `kb/current/in-flight.md`.
7. **Debt and risk, ranked by likelihood and how soon** it would bite (a table: item, likelihood, when, evidence). -> `kb/risks-and-debt.md`.

## BA or product

Plain language, no code in the text, but keep the source references (in `## Evidence`) so engineers can check you.

1. **Domain glossary**: the business terms as the system uses them, and where a term means two things. -> `kb/glossary.md`.
2. **Business processes, step by step, with actors and rules**: who does what, in what order, what decides the outcome.
   -> `kb/domain/<process>.md` (`flowchart`, or `stateDiagram-v2` for a status lifecycle).
3. **Business rules as implemented**, and where they differ from the requirements or docs (record in `kb/doc-vs-code.md`).
   -> `kb/domain/business-rules.md` (a table: rule, where implemented, matches requirements?).
4. **User roles and permissions**: who can do what, as the code enforces it. -> `kb/domain/roles-and-permissions.md`.
5. **What is built, partly built, and only planned**: cross-check tickets/backlog against code and feature flags.
   -> `kb/domain/built-vs-planned.md` (a table with an evidence label per row).
6. **Open questions for stakeholders**: decisions that need a business answer, with who could answer. -> `kb/open-questions.md`.

## Designer

1. **User-facing surfaces and main journeys as implemented**: screens/pages/emails/notifications, and the main paths between them,
   from routes and components. -> `kb/flows/<journey>.md`.
2. **The design system in practice**: components actually used (and how often), tokens, theming, where styles are ad hoc, how consistent it
   is. -> `kb/system/design-system.md`.
3. **States handled or missing**: for each main surface, which of empty / loading / error / permission-denied / offline are handled
   (a table: surface x state, with evidence). -> `kb/system/ui-states.md`.
4. **Where implementation differs from the design source** (Figma or similar, when accessible): record in `kb/doc-vs-code.md`.
5. **Accessibility and responsive behaviour**, as far as code shows (labels, roles, focus handling, breakpoints). Say plainly that code
   alone cannot confirm actual accessibility. -> `kb/system/accessibility.md`.
6. **How design work reaches engineering**: handoff process, who reviews UI changes, where specs live. -> `kb/delivery/design-handoff.md`.

## QA

Same spirit: what a tester needs in the first weeks, verified rather than assumed.

1. **Test strategy as practised**: which kinds of tests exist (unit, integration, end-to-end), where they live, how they run in CI,
   what they actually cover. -> `kb/delivery/test-strategy.md`.
2. **Environments and test data**: which environments exist, how to get access (describe the process; never copy credentials), how
   test data is created, what is shared and what is isolated. -> `kb/delivery/environments-and-data.md`.
3. **Coverage gaps**: risky areas with little or no automated coverage. -> `kb/risks-and-debt.md`.
4. **Flaky or high-risk areas**: from CI history, reverts, hotfixes, high-churn code. -> `kb/risks-and-debt.md`.
5. **How defects flow**: where they are reported, triaged, fixed, verified, released; who decides severity. -> `kb/delivery/defect-flow.md`.
6. **Acceptance and business rules to test against**, linking to the domain pages. -> link to `kb/domain/`.

## Other roles

Ask: *what decisions will you need to make in your first month?* Then work back: for each decision, what do they need to know, which
sources would tell them, and how reliable are those. Build the pages from that list, choosing the closest guide above for method.
Add the role to `atlas.config.yaml` under `roles` (a lowercase id such as `data-analyst`) and create `roles/<role>.md`.
