---
name: aik-check-change
description: Compares a change (pull request, branch range or files) with agreed criteria and scope, and writes a cited check artifact. Use when someone chose compare-a-change from check, names a PR or diff, or runs /aik-check-change.
disable-model-invocation: true
---

# Aik check-change

**Standards:** When `standards_dir` is present in `aik resolve --json`, read `standards_dir/playbooks/change-and-versioning/playbook.md` first; for backlog shape also `standards_dir/playbooks/engineering-artifacts/playbook.md`; otherwise follow `AGENTS.md`.

## Baseline and delta labels

Name the baseline you compare against (approved story, brief, commit range). Classify each material item with exactly one label from the change-and-versioning playbook: **NEW**, **CHANGED**, **REMOVED**, **UNCHANGED**, **IMPACTED**, **OPEN**. Append corrections; do not overwrite prior approved text.

This compares what was built with what was intended and writes the result down, so the reviewer starts from a list instead of a blank page. It does **not** decide whether the change is good, safe or complete: a person does.
Read `WORKING-AGREEMENT.md` and the "Work artifacts" section of `AGENTS.md` first.

## Steps

1. **Identify the inputs**: the story (its numbered acceptance criteria), the brief that declares the expected `paths:`, and the change: a PR (`--pr <n> --repo owner/name`), a git range in a registered clone (`--range base..head --source <repo-id>`), or a list of files. Pull requests are read-only: never comment on, approve, merge or push to one.
2. **Scope**: `node scripts/scope-check.mjs work/<ID>/brief-<role>.md <the change options>`, once per brief if there are several and their `paths:` differ (and say which you used). Note the files outside the declared paths, declared paths nothing touched, and the `kb/` pages that rest on touched files. This compares paths only; say so.
3. **Scaffold**: `node scripts/work.mjs new check <ID> --owner "<name>" --origin agent --parent work/<ID>/story.md`.
4. **Criteria section**: one numbered line per acceptance criterion of the story, **in the same order and count**, each beginning with a bold verdict:
   - `**met**` or `**partly met**`: cite the lines of the change or its tests that show it, as code at the commit (`[repo@sha] path:lines`). Read what the code does (conditions, defaults, error paths); a comment is what someone wrote, not proof of behaviour, so a criterion shown only by a comment is at most partly met.
   - `**not met**`: cite the code that does something else, or say what is absent.
   - `**no evidence**`: when there is nothing to cite. This is the honest answer for a criterion nobody tested or implemented visibly (for example behaviour on a restart, or under load that no test exercises). Do not mark it met because it is plausible.
   You judge what the cited lines show, not what the author probably meant, and not whether the criterion is a good one.
5. **Scope section**: what the change touched outside the brief, what the brief covers that the change did not, and the `kb/` pages resting on touched files (recommend `aik-refresh` after merge; do not edit those pages here). Cite each fact.
6. **File findings** for mismatches where both sides can be cited (`node scripts/findings.mjs new ...`; `node scripts/findings.mjs list` first to avoid duplicates): a changed file outside the brief; a change that contradicts the story or the knowledge base; a story criterion the code contradicts. Point to each from Open questions. A gap with only one side is an open question instead.
7. **Check it**: `node scripts/lint-work.mjs` (a "met" with no citation is an error), `node scripts/sync-status.mjs`, then the `aik-verify` skill on the check, because its verdicts are claims about code.
8. **Tell the user** the counts per verdict, the criteria with no evidence, the out-of-scope files, the findings raised, and what you could not check (you did not run the code or the tests unless you say you did; a verdict is about what the lines show). The check is not approved by anyone.

You never mark a story, check or finding as approved, decided or closed, and you never describe a change as ready to merge. The reviewer does that.
