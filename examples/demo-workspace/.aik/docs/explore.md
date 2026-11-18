# Explore: when you do not know what to ask

Four steps. You need a registered source and an orientation page; `aik status` tells you when you are there.

1. **Start.** In Cursor chat (not the terminal):

   ```text
   /aik-explore
   ```

   It uses the role or roles you gave `/aik-onboard` (if none is recorded, it infers one from what you say and states it in one line) and asks you one thing: **guided** (the default) or **unattended**.
2. **Choose from the agenda.** About ten questions about this system, grouped by topic, each with one line on why someone in your role cares. Pick, reorder, drop, or add your own.
3. **Take them one at a time.** Each answer is a few lines, cited, with a link to the page for depth. After it come one or two follow-ups or concerns: go deeper, move on, or stop.
4. **Read the recap.** What you now know (links to pages), what is still open, what to explore next time.

Come back whenever you like: `/aik-explore` picks up where you left off. `aik explore status` shows where you are.

## Guided or unattended

| | Guided (default) | Unattended |
|---|---|---|
| Pace | Stops after every question; you steer | Works through the agreed agenda without stopping |
| Follow-ups | You choose whether to go deeper | Written down for next time, not chased |
| You get | The recap when you stop | One short digest (350 words at most), saved to `.aik/explore/digest.md` |
| Commits | Offered at the end, on a branch | **Never**: nothing is committed or pushed |

## What it will and will not do

It plays a curious newcomer in your role, so its questions come from this team's material: where documents and code disagree, pages your role needs that are still empty, what changed lately, and your first task. **It generates questions, never answers.** Every answer comes from the registered sources and cites them; when they do not say, it says so and the question goes on `kb/open-questions.md` with someone to ask.

- A **concern** ("is it intended that...?") is shown in chat, labelled "Worth confirming (my reading, not a fact about the team)", with what it rests on cited. If two sources disagree it becomes a finding; if it is a gap it becomes an open question. It is never written into a page as a statement.
- What it learns is written into `kb/` the normal way: cited, checked by a second agent (`/aik-verify`) before it is offered, and not marked as reviewed by a person. It does not invent your background.
- It keeps things short on purpose, so this does not become more to read: about ten questions, answers of a few lines, a digest of a few minutes.

## Where your progress is

In `.aik/explore/` (your role, the agenda, which questions are covered, skipped or open, and the digest). It is **yours alone**: git-ignored, never committed, so teammates do not see what you have not yet understood. It holds links to pages, never answers; delete the folder to start over. A workspace made before 0.7.0 does not list the folder in `.gitignore`; the first write adds it to your clone's own ignore list (`.git/info/exclude`) and says so. Add `.aik/explore/` to `.gitignore` if you want it for everyone.

| Command | What it does |
|---|---|
| `aik explore status` | Your role, the agenda, what is covered, what is next |
| `aik explore candidates` | The material questions are drawn from (gaps, findings, recent activity) |
| `aik explore check` | Validates the progress file and the digest's length |

The rest (`role`, `mode`, `add`, `move`, `mark`, `reset`) is what the skill uses; `aik explore --help` lists it.

**Role is free text.** `/aik-onboard` infers the person's field and role from what they say and the material, says it in one line, and records the confirmed words. `aik explore role "plant supervisor, night shift"` records one or more (the first is the main one), and `/aik-explore` draws its questions from them. Stage 3 of onboarding writes `kb/` topics, not per-role pages. An older progress file with one `role` still loads.

## What was and was not run

See [status.md](status.md): the skill has been followed by an agent in unattended mode only; guided mode has not been run end to end with a person.
