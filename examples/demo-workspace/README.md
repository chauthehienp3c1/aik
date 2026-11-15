# Pebble Pizza demo workspace

> **FICTIONAL.** Pebble Pizza, the `pebble-api` repository, the people named here (Ada Example, Ben Sample, Cleo Placeholder), the design draft and the meeting do not exist.
> Everything in this folder was invented to show what a filled-in team-atlas workspace looks like and to give the engine's scripts something to run against.
> Never copy anything from here into a real knowledge base.

This is a complete workspace, created with `atlas init` and then filled in by hand: a few pages are real examples of good practice, the rest are placeholders, as they would be in a new workspace.

## What to look at

| Open | To see |
|---|---|
| [`kb/index.md`](kb/index.md) | The generated index, by topic and by role |
| [`kb/orientation.md`](kb/orientation.md) | A ten-minute overview: one diagram, a citation on every statement |
| [`kb/system/map.md`](kb/system/map.md) | A system map (`flowchart`) |
| [`kb/flows/place-order.md`](kb/flows/place-order.md) | A flow (`sequenceDiagram`), **deliberately stale** (see below) |
| [`kb/decisions/0001-kitchen-tickets-via-queue.md`](kb/decisions/0001-kitchen-tickets-via-queue.md) | A decision whose reason is one person's account in a meeting, attributed and quoted, with a person to ask |
| [`kb/domain/order-lifecycle.md`](kb/domain/order-lifecycle.md) | A status lifecycle (`stateDiagram-v2`) |
| [`kb/doc-vs-code.md`](kb/doc-vs-code.md) | A generated view of the findings register: where a draft, an artifact or a change disagrees with the code |
| [`work/PEB-42/`](work/PEB-42/) | One work item through every stage, slimmed from two bloated AI-written originals (see below) |
| [`findings/`](findings/) | One small file per mismatch; all open, because only a person can close one |
| [`kb/open-questions.md`](kb/open-questions.md) | Gaps recorded as questions, each with someone to ask |
| [`roles/developer.md`](roles/developer.md) | A role reading path: links only, no copied content |
| [`sources/manifest.yaml`](sources/manifest.yaml) | Six sources, with trust tiers and spot-check verdicts |

Pages not mentioned above (delivery, risks and debt, the other roles) are placeholders.

## Try the scripts

From this folder (Node 18+, nothing to install):

```bash
node scripts/doctor.mjs         # healthy; warns if optional tools are missing
node scripts/build-index.mjs --check
node scripts/lint-kb.mjs        # passes; reports the code citations as UNCHECKED (no clone yet, as in CI)
node scripts/check-stale.mjs    # see below
```

### The deliberately stale page

`kb/flows/place-order.md` was verified at commit `75319f4`; the fictional repository has since changed `src/payments/`. With no clone of the repo registered, `check-stale` can only compare against the commit in the manifest, so it reports the page as **possibly stale**.
To get a **confirmed** answer, build the fictional repository (the dates, authors and contents are fixed, so the commit hashes match):

```bash
node ../make-pebble-api.mjs /tmp/pebble-api        # from examples/demo-workspace
mkdir -p .atlas && printf 'repo_paths:\n  pebble-api: /tmp/pebble-api\n' > .atlas/local.yaml   # git-ignored
node scripts/check-stale.mjs                       # now: stale, naming src/payments/charge.ts
```

With the clone registered, `node scripts/lint-kb.mjs --require-checked` also opens every code citation (commit, file, line range): all the citations in the demo (knowledge pages, work artifacts and findings) then resolve.
The pages show **no second-agent check and no human review** in their banners: that is the honest state of the demo, because nobody has run `/atlas-verify` or `node scripts/review.mjs` on them.

(`.atlas/local.yaml` is git-ignored; delete it to go back to the no-clone report.)

## A work item, start to finish: `work/PEB-42/`

The team's AI wrote a product requirements document (about 830 words) and a user story (about 460 words) for one small change: no customer texts between 22:00 and 07:00. Both are kept as ingested sources, `notify-prd-original` and `notify-story-original`, as the "before". Each hides one real rule among filler, and each contradicts the code once (the PRD says no text is sent today; the story names a status the code does not have).
The artifacts in `work/PEB-42/` are the "after": every line cites the original, `left-out-*.md` lists mechanically what was not carried over (the 14 lines of the PRD that look like a rule, limit or number are listed there for the owner to judge), and the two contradictions are open findings.

| File | Stage | Note |
|---|---|---|
| `opportunity.md` | Discover | From a support meeting transcript |
| `feature.md`, `story.md` | Define | Slim versions of the bloated originals; tier `high` and `medium` |
| `design-note.md` | Design | Written by a person (a high-tier change needs one) |
| `brief-developer.md`, `brief-qa.md` | Build, Verify | What exists today is cited; "Proposed" is labelled an agent proposal |
| `check.md` | Verify | Criterion 3 (sent exactly once after a restart) has **no evidence**; the change also touched `src/payments/charge.ts`, outside the brief (F-0007) |
| `release-note.md` | Release | Says what is not included |
| `outcome.md` | Learn | Result left empty: no report has been ingested |

Nothing here is approved or decided: `node scripts/work.mjs approve` and `node scripts/findings.mjs decide` only run at a terminal, for a person.
The change itself is on branch `feature/quiet-hours` of the fictional repository (`node scripts/scope-check.mjs work/PEB-42/brief-developer.md --range main..feature/quiet-hours --source pebble-api` lists the file outside the brief).

## Keeping the demo in step with the engine

The engine files in here (`scripts/`, `.cursor/skills/`, ...) are copies, like in any workspace. After changing the engine, run `npm run demo:sync` in the `team-atlas` repository to refresh them; the engine's tests fail if they drift.
