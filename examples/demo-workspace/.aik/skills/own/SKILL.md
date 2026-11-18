---
name: aik-own
description: Helps the owner of something handed over (a work artifact, an ingested PRP or design document, a file in a team repo, a code pull request or the change on a branch) show that they can explain it. Asks two or three evidence-backed questions, compares the owner's answers with the quoted lines, and records an ownership note that the owner signs at a terminal. Use when someone says /aik-own, asks to prove they own or understand an AI-assisted document or PR, to answer questions about what they are handing over, to see what is waiting for them, or to review someone else's ownership note.
disable-model-invocation: true
---

# Aik own

**Standards:** When `standards_dir` is present in `aik resolve --json`, read `standards_dir/playbooks/change-and-versioning/playbook.md` first; otherwise follow `AGENTS.md`.

This skill exists because: AI generated it; the human owner is accountable for understanding it, validating it, and being able to explain it.

A note records what the owner answered about something they hand over, and the line each answer rests on. It shows where the owner was unsure; it does **not** prove they understood it, and it never blocks anything. There is no score, no pass mark and no per-person total: you record answers, never grades.
Read `WORKING-AGREEMENT.md` and the "Work artifacts" section of `AGENTS.md` first. Only the owner answers; you ask, compare and write down.

## Steps

1. **Pick the target.** With nothing typed after `/aik-own`, run `node scripts/own.mjs due` and let the person choose from what is waiting. `review <target>`: go to step 9.
2. **Resolve what was typed.** Run `node scripts/own.mjs resolve "<input>"` with the person's text unchanged (a path, a folder, a repo folder, a GitHub pull request or file URL, a document URL, or `work/<ID>/<kind>.md`). One target: continue. Several: show each with its note state (none, not signed, signed, outdated) and let the person pick one, or say "all" and do them one after another: one note per document, never one note for a folder. When it reports more than it listed, ask for a narrower folder. If it reports a problem, repeat the problem and the hint as they are and stop. Never fetch a URL yourself, and never guess a repo or a page the script could not match: a page that is not ingested needs `/aik-ingest` first.
3. **Placement, first time only.** For a file of another registered repo, run `node scripts/own.mjs place`. If nothing is remembered for that repo, ask the one question: keep notes for that repo's documents in the repo under `ownership/` (recommended: same pull request as the document) or in this workspace. Then run `node scripts/own.mjs place <source-id> --to <choice>`. Never choose for the person, and never ask again once a choice is listed.
4. **Read** the target, its parent, and for a pull request or a change the diff, the story, the brief and `check.md` if present. Pull requests are read-only: never comment on, approve or push to one. If a pull request changes only documentation, lock files or formatting, say the note is optional and stop unless the person wants one.
5. **Draft the questions**: the number in `ownership.questions` of `aik.config.yaml` (default 3; at least one multiple choice and exactly one in the owner's own words), shaped by [question-guides.md](question-guides.md) for the kind. Every choice has 3 or 4 options, every wrong option is a real statement from the material, and the owner can always answer "not sure". Take every quote with `node scripts/cite.mjs find` or `show`; never write one from memory, and never give a line number (the script finds it).
6. **Ask once.** Put all the choice questions in one Cursor question card, with "Not sure" as a choice (a numbered list in chat if the card is unavailable, answered like `1B 2 not sure`). Shuffle the options so the supported one is not always in the same place. Then ask the own-words question as one chat line. Do not show which option the material supports before the person has answered.
7. **Compare.** For each answer that differs from what the material supports, show the quoted line beside the answer and ask which is true: "I misread it" (`reread`) or "the artifact is wrong or unclear" (`disputed`). Do not argue and do not pick for them.
8. **Act on a dispute or a "not sure".**
   - Disputed and both sides can be cited: raise a finding (`node scripts/findings.mjs new`) and list its id in `findings`.
   - Disputed and the artifact is not approved: the owner says what to change; edit only on their instruction.
   - Disputed and the artifact is approved: say what should change and why; the owner edits it and approves it again.
   - Not sure: add a line to the artifact's Open questions (not approved) or to `kb/open-questions.md`, naming the owner.
9. **Record.** Write the JSON below to `.aik/verify/own-input.json` (git-ignored), run `node scripts/own.mjs record --from .aik/verify/own-input.json`, then `node scripts/sync-status.mjs` and `node scripts/lint-work.mjs`. Tell the person the path `record` printed and the one terminal command that signs: `aik work approve <file>` for a work artifact that is not approved yet (it signs the note in the same confirmation), otherwise `aik own sign <target>`. For a pull request or a change, also give `aik own show <target> --paste`: they paste that block into the pull request description; you never write to GitHub.
10. **Review mode** (`/aik-own review <target>`): run `node scripts/own.mjs show <target>`, show each quoted line beside the answer, and suggest one or two follow-up questions for the reviewer to ask the owner in person. Write nothing.

```json
{
  "target": "work/PEB-42/story.md",
  "owner": "the artifact's owner, exactly as in its frontmatter (free text for other targets)",
  "head": "pull requests and branch changes only: the commit the quotes are read at (from resolve)",
  "findings": ["F-0008"],
  "items": [
    { "type": "choice", "focus": "boundary", "question": "...", "options": ["...", "...", "..."],
      "expected": 2, "answer": 2, "resolution": null, "quote": "verbatim text from the target", "path": "pull requests and branch changes only" },
    { "type": "words", "focus": "explain", "question": "...", "answer": "the owner's sentence, verbatim", "quote": "verbatim text" }
  ]
}
```

`answer` is 0 for "not sure", otherwise the option number the owner picked; `expected` is the option the material supports; `resolution` is `reread` or `disputed` only when they differ. `record` works out each outcome itself and refuses a quote that is not word for word in the target, so a note cannot say more than the material does. A note is out of date only when a line it quotes disappears: a typo fix elsewhere does not trigger a new set of questions.

## Hard rules

- Never show the option the material supports before the owner has answered.
- Never answer for the owner. Record their words verbatim, including "not sure".
- Never state, compute or hint at a score, a pass or a fail.
- Never run `node scripts/own.mjs sign`, never write or edit `signed` in a note, and never edit `ownership/index.md`: a person signs at a terminal, the index is generated.
- Never say a note proves understanding, and never tell anyone a note is signed on their behalf.
- Never write anywhere except through `record`. It may write one note under `ownership/` of a registered repo the person chose with `place`, and it never commits or pushes there.
