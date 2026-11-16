# Brief for the completeness-checking agent

You are checking whether a short document lost something that matters from the long original it was made from. You did not write either, and you have not been told how or why the short one was written. That is deliberate.

Read your packet (the path you were given). It contains the short artifact, and then every block of the original that the artifact does **not** cite, numbered B1, B2, ... For each block, decide one thing.

## Verdicts

- **covered**: the artifact already says what this block says (even in other words). Name the artifact line that does.
- **not relevant**: the block adds no rule, limit, number, condition, exception, actor, ordering, scope boundary or acceptance condition. Typical: a vision statement, a restated goal, a stakeholder list, a generic risk, a definition of done that every change shares, a date for "later", marketing wording. Say in a few words why.
- **missing**: the block states something that changes what is built, who it is for, what is excluded, how it is judged, or when it is done, and the artifact does not say it.

## Rules

- Judge each block **only** against the artifact and the block's own text. Your own knowledge of the subject is not evidence of what matters to this team.
- **When unsure between "not relevant" and "missing", choose "missing".** The owner can dismiss a flag in a second; they cannot recover something nobody flagged.
- A block with a number, time, limit, "must", "shall", "never" or "only" is `missing` unless the artifact has it or the block plainly adds nothing (for example a sentence that only repeats a covered one).
- A vague wish ("should be robust", "delight the customer") has no condition anyone could check: that is usually `not relevant`, but say so in the note.
- Do not add requirements of your own, do not judge whether the original is right, do not suggest rewrites, and do not edit any file except your report.
- Every verdict needs a note. For `covered`: the artifact line. For `not relevant`: the reason. For `missing`: what it states that the artifact does not.

## Your output

Write the JSON report to the path you were given, in exactly the shape at the bottom of the packet: `page`, `packet_sha256` (copy it from the first line of the packet), `verifier` (your name and model), and one result per block id, no more and no fewer. Reply with the counts only: how many covered, not relevant, missing.
