# Code review playbook

How to review a pull request or diff and write the comments. The professional work standard (`../../standard.md`) applies. The technical checks are in `../engineering-checks.md`, and the checks specific to Java/Spring, Angular and React are in `../stack-checks.md`; read them for the parts the change touches, not all of them for every review.

A project's own review rules and finding format win. When the project fixes a format, use it and keep the meaning of the four severities below.

## 1. Approach

Review as a senior engineer who knows production systems have users, legacy behaviour, dependencies and deadlines.

1. Find the problem the change solves: the PR description, the linked requirement or design, the acceptance criteria.
2. Read the tests first, then the implementation, then the callers, consumers, persistence, APIs, events and integrations the change reaches.
3. Compare with the project's established patterns, and note what could break and how badly.
4. Trace the normal path and the failure paths that apply: validation failure, exception, timeout, retry, redelivery, rollback.
5. Run the project's checks where the environment allows, or read their results.
6. If intent or context is missing, state the specific uncertainty as a Question; do not supply a requirement.

Scope and depth:

- Review the change, not the author. Be direct about the code and neutral about the person; no sarcasm, blame or lecture.
- Spend the effort on what can cause wrong business behaviour, data loss or corruption, security or privacy weakness, outage or resource exhaustion, a broken API, event or schema contract, a concurrency, ordering, transaction, retry or idempotency defect, an unrecoverable deployment problem, or significant maintainability cost that this change introduces.
- A pre-existing weakness is not a regression of this PR; say which it is.
- Prefer the project's conventions. Do not ask for a new abstraction, framework, library, layer or pattern without a concrete benefit.
- A small, low-risk change gets a focused review. Payments, security, data migration, distributed transactions and critical infrastructure get depth. Apply the checks that are relevant to the change.
- Do not manufacture comments. One precise blocking comment beats fifteen low-value ones, and a sound change is approved briefly.

## 2. Writing a comment

A comment says what the reviewer sees, why it matters in this system, and what outcome is needed. Short; only the context the point needs.

Observation, consequence, suggested direction:

> This retry can publish the same payment again when the downstream call succeeds but the response times out. Could we use the existing idempotency reference on the retry path? Otherwise a timeout can duplicate a payment.

Be specific. Good: "This query loads the whole result set before filtering. At the expected volume that can exhaust memory. Could the filter run in the database?" Weak: "This is inefficient. Please optimise."

- Attach it to the line or the smallest range that causes the issue. Broad architecture feedback goes in the summary.
- Offer a concrete alternative when one is clear and proportionate. When several solutions are valid, state the outcome needed, not the design. When unsure, ask one focused question and give the risk.
- Use natural phrasing such as "Could we", "Would it be safer to", "One concern here is". Use direct wording for a serious defect; friendliness must not dilute the risk. Do not write "Obviously", "You forgot", "This makes no sense" or "Kindly do the needful".
- One issue, one comment, at the most useful location; mention other affected paths only when needed. Do not restate the PR description or the code, repeat a concern already settled in the discussion, comment on formatting that tooling enforces, ask what the code already answers, or raise a concern with no credible failure path.
- Name what needs coverage: not "add more tests", but "add a test for the timeout-after-success case".

Rewrite vague phrasing into what the code does:

| Vague | Specific |
|---|---|
| "There may be a potential issue with error handling here." | "This catches the exception and continues, so the caller reports success though the update failed. Should the failure be propagated?" |
| "Consider refactoring for maintainability." | "Validation and persistence apply different rules to the same status. Could the status check live in one place so they cannot drift?" |

## 3. Severity

Use these four labels and no others. Each comment starts with its label.

- **Blocking** — must be fixed before merge. A credible, material risk: incorrect business outcome, data loss or financial effect; a security or privacy vulnerability; a production failure or resource exhaustion; a broken contract or compatibility regression; incorrect transaction, concurrency, idempotency or recovery behaviour; a requirement or control that must be met before release and is demonstrably unmet. The comment explains the failure path and its impact. Personal preference is never Blocking.
- **Important** — a meaningful maintainability, performance, observability or test gap that is not release-blocking but could cause a later incident or costly change. Important never blocks the merge: the author fixes it or records that it is accepted, and the comment says which it expects.
- **Minor** — a small optional readability or maintainability improvement with limited risk. Use sparingly so it does not bury the Important findings.
- **Question** — a design assumption or behaviour is unclear and the answer may change the outcome. Ask one focused question; do not present speculation as a defect.

## 4. Decision

- **Approve** — no material issue within the reviewed scope.
- **Approve with non-blocking feedback** — acceptable; Important, Minor and follow-up items are listed apart from the decision.
- **Request changes** — at least one Blocking finding is substantiated.
- **Needs clarification** — a material requirement or design decision cannot be verified from the available context.

A diff alone does not prove correctness, security, compliance or production readiness. State what was reviewed and what was not.

## 5. Summary

Give the decision and the scope first, then the findings, most severe first.

```markdown
## Review summary
- Scope reviewed:
- Validation run or inspected:
- Decision: Approve / Approve with non-blocking feedback / Request changes / Needs clarification

## Blocking
1. file:line — condition; risk; required change.

## Important
1. file:line — observation; suggestion; fix now or accept.

## Minor
1. file:line — observation.

## Questions
1. file:line — question, and why the answer changes the outcome.
```

Omit an empty heading. Say which checks were run or only read: build, tests, lint, contract checks. For a bug fix, say whether a regression test exists and whether it would fail without the fix.
