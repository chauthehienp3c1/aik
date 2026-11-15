---
title: Open questions
summary: What nobody could find out from the sources, and who to ask.
roles: [all]
kind: reference
sources:
  - repo: pebble-api
    paths: [src/orders/, .github/workflows/]
  - transcript: kitchen-sync-2026-09-03
verified_at: { date: 2026-11-15, commit: 2d462c2 }
evidence: documented-only
---

# Open questions

> What nobody could find out from the sources, and who to ask.

*Fictional demo content.* Each item is a gap, not a guess. People are suggested from who wrote or reviewed the relevant code or who spoke about it.

| # | Question | Why it matters | Ask | Source of the suggestion |
|---|---|---|---|---|
| 1 | What happens to an order left `placed` after a failed charge? Is it cleaned up? | Unpaid orders may pile up; the design draft claims a 15-minute auto-cancel that the code does not have | Ben Sample | author of recent notification work, not of checkout; ask Ada Example if he does not know |
| 2 | Who moves an order from `paid` to `accepted`: kitchen staff or an automatic step? | Decides who the kitchen display app writes back to | Ada Example | wrote `src/orders/lifecycle.ts` |
| 3 | How are releases deployed? | CI only runs tests on pull requests; there is no deploy definition in this repo | Ben Sample | most recent committer to `.github/workflows/` (history) |
| 4 | If a second kitchen opens next quarter, how will tickets be routed per location? | Would change the `kitchen-tickets` queue design | Cleo Placeholder (asked it) and Ben Sample (answered "nobody has decided") | transcript `kitchen-sync-2026-09-03` |
| 5 | Does the kitchen display app handle duplicate or out-of-order tickets? | The queue makes redelivery possible | Ada Example | said the display used to crash (transcript) |

## Evidence

- **Verified** - questions 1-3 are gaps in the code and CI definition: `src/orders/`, `.github/workflows/ci.yml`
- **Documented only** - questions 4-5 arise from what was said in transcript `kitchen-sync-2026-09-03`
