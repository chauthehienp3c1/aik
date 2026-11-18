---
name: aik-check
description: "Checks work against what was agreed — compare a change, second-check a page, refresh stale pages, or list disagreements. Use when someone wants to check, compare, verify or test against criteria, or types /aik-check."
disable-model-invocation: true
---

# Aik check

**Standards:** When `standards_dir` is present in `aik resolve --json`, read `standards_dir/playbooks/change-and-versioning/playbook.md` first; otherwise follow `AGENTS.md`.

Pick one path unless the input already names it:

| Choice | When | Follow |
|---|---|---|
| **Compare a change with its item** | A pull request, branch range or file list should match a story and brief | `.aik/skills/check-change/SKILL.md` |
| **Second opinion on one page** | One knowledge-base page needs an independent pass | `.aik/skills/verify/SKILL.md` |
| **Update out-of-date pages** | Stale report or changed sources; pages need re-verification | `.aik/skills/refresh/SKILL.md` |
| **List where documents disagree** | Documents, code and work artifacts may conflict; the team decides | `.aik/skills/reconcile/SKILL.md` |

When the input is a PR URL, PR number or `check this pr`, go straight to **Compare a change with its item**. When they name one `kb/` page, go to **Second opinion**. When they mention stale or sync, prefer **Update out-of-date pages** if only freshness is in scope, else **List where documents disagree** when mismatches are the topic. Otherwise show ONE `AskQuestion` card with the four choices (Recommended: the choice that best matches their sentence).

Never chain `aik-refresh` after `check-change` in the same run unless the person asks.