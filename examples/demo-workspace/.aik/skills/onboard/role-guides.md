# Reading-path examples for stage 3

These are **illustrations, not a dispatch table**. Work out who the person is and what they must be able to do (see "Field and role" in `SKILL.md`), then choose the topics from what the registered sources actually hold. Adapt an example, mix two, or ignore all of them. Do not name a role the person did not describe, and do not look up a guide by role name.

How to turn an example into stage 3 work:

- Start from what the person must be able to explain, perform or locate afterwards. Each topic names that outcome and the `kb/` page that will hold the finding. Reuse an existing page when one covers it.
- A topic with no source behind it is skipped (a gap goes on `kb/open-questions.md` with a person to ask), never filled from what such a team usually has.
- Pages follow `AGENTS.md`: a footnote citation on every statement, definitions in `## Evidence`. Templates in `templates/` are optional starting points; pick the page type and sections the material supports and skip empty ones. Skim pages: one diagram at most, about five minutes. Depth pages (`layer: depth`) have no reading-time cap, several diagrams (each ≤12 nodes) and a **Not covered yet** list for gaps.

**What an example asks you to find is not always something a page may say.** A page states only what a registered source states. Where an example asks for a count, a rate, a ranking, a comparison or a judgement (ownership concentration, failure rate, "how consistent", "ranked by likelihood"), you may work it out and tell the person in chat with the command that produced it, but it stays off the `kb/` page unless a source states it. What you could only reason out becomes a question on `kb/open-questions.md`. A page that is thinner but true beats a rich page nobody can check.

Stop after each topic and let the person steer, unless `node scripts/onboard.mjs status` shows `pace continuous`. `/aik-explore` reads this file too, as a source of ideas for what a newcomer in this field needs.

## Everyone, whatever the field

Orientation (`kb/start-here.md`, `kb/orientation.md`), the vocabulary (`kb/glossary.md`), the big picture (`kb/system/map.md` only if every box and arrow is cited), who owns what as a source states it (CODEOWNERS, a named owner in a document; a lone name in history is an open question, not ownership), and what changed recently (cited; do not call merged items "priorities" unless a planning source does).

## Software: a developer, tech lead or architect

Local setup and how a change reaches production, as the README, scripts and CI define them (run the safe commands and tell the person what happened; never deploy). Code layout and where a change goes. One real request traced end to end with a file reference at each hop. Boundaries, integrations and contracts, each cited to the client, config or schema file; where a design document and the code disagree, file a finding (`node scripts/findings.mjs new`) with both sides cited. Decisions only as a record states them. Conventions as one cited exemplar each. Gotchas only as a source states them (reverts, TODOs, known-issue docs).

## Software: a product owner, analyst or tester

Business terms as the system uses them. Processes step by step with actors and rules, and where the rule as implemented differs from the requirement (a finding). Roles and permissions as the code enforces them. What is built, partly built and only planned, cross-checked between tickets and code. For a tester: which tests exist for which areas, environments and how defects flow. Plain language in chat; citations stay in `## Evidence`.

## Operations: a bank operations officer or claims handler

Products and transaction types in the vocabulary of the procedures. The end-to-end journey of one transaction with the hand-offs between teams. Controls and the step each one applies to. Exceptions, escalation and who decides, as the procedures state them. Which system or ledger is the source of truth for what.

## Finance: an accountant or controller

The entity and its policies (`templates/policy.md`). Accounts and the transaction lifecycle. Reconciliations and the close, step by step with the owner of each step. Approval limits and obligations as the policy states them. Where two policies or two versions disagree: both statements, with version and date, and the person who should decide.

## Manufacturing: a plant supervisor or operator

Site safety rules. The production flow from input to output. What each workstation does and the work instruction it follows. Quality checks and what happens on a failed one. Abnormal conditions: stops, alarms, recovery, who is called. Equipment and maintenance records as the manuals and logs state them.

## Policy or compliance: a policy analyst, auditor or approver

The policy library: what governs what, each document's status, version and effective date. Obligations and the procedure that meets each (`templates/obligations.md`). Decisions and exceptions already recorded. Retired or superseded material, flagged only with evidence. Open questions for the owner of each policy.

## When none of these fits

Ask one question: *what decisions will you need to make in your first month?* Then work back: for each decision, what the person must know, which sources would tell them, and how reliable those are. Build the topics from that list, borrowing the method of the closest example. Do not add the person's role to a config file or write a reading-path file: the reading path is told in chat from `kb/` pages when they ask (`/aik-ask`).
