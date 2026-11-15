---
name: atlas-ask
description: Answers a question about the team's system with evidence and labels, checking the knowledge base first and the sources second, then writes what was learned back into kb/ so the knowledge base grows from use. Use when someone in a team knowledge-base workspace asks how something works, why something is the way it is, who knows about something, or what the team has decided or built.
---

# Atlas ask

Someone on the team has a question about the system. Answer it in a way they can trust and repeat, and make sure the next person
who asks the same thing gets the answer from the knowledge base instead of from another investigation. This is the main way the knowledge
base grows after onboarding: every good answer is a page waiting to be written.

`AGENTS.md` (trust order, evidence labels, page style) governs everything below. The reason for the order of work: the knowledge base is
cheaper and already organised, but may be stale; the sources are authoritative but expensive. So you use the first to find your way and the
second to check it.

## 1. Consult the knowledge base first

1. Read `kb/index.md`. Open only the pages that look relevant; the index is there so you do not read everything.
2. For each page you rely on, look at its `evidence`, `verified_at` and `sources`. A page may be stale: run
   `node scripts/check-stale.mjs` and see whether it is listed. If it is, tell the user, and either re-verify the part you rely on (step 2)
   or say that the answer comes from a page that may be out of date.
3. If a page is a placeholder (`status: placeholder`), it holds no knowledge. Treat the question as unanswered by the knowledge base.

## 2. Consult the sources if the kb does not settle it

Go in trust order (code, tests, config and CI first; then git history and PRs; tickets; transcripts; human docs; AI-generated or undated docs last).

- **Code lives outside the workspace.** Find the local clone in `.atlas/local.yaml` (`repo_paths`) or ask the user where it is. Read it in place;
  do not copy it into the workspace.
- **Everything else** is in `sources/normalized/`, listed in `sources/manifest.yaml` with a trust tier and a reliability verdict. A source marked
  `stale` or `unverified` is a claim to check against the code, not a fact.
- A doc that disagrees with the code: the code wins for what happens today. Record the disagreement in `kb/doc-vs-code.md`.
- A meeting transcript that says something was decided: confirm it against code, a PR or a ticket before saying it happened.
- If you can run something locally to check (a test, a build), that is stronger than reading; never touch shared environments or deploy.

## 3. Answer, with labels

Give the answer first, in plain language, then the support. Label each finding **Verified** (seen in code, tests or config), **Documented only**
(a doc says so, not confirmed) or **Inferred** (reasoning from indirect evidence, with the evidence stated). Cite files, pages or sources.

If you could not find something, say so and do not guess: a plausible guess that looks like a fact is the worst outcome, because the person
will repeat it to the team. Instead, put it on `kb/open-questions.md`. For anything that lives in people's heads (why a decision was made,
what is about to change), name a person worth asking and why, drawn from who wrote or reviewed the relevant code
(`git log -- <path>`, `git blame`, PR reviewers).

## 4. Write what you learned back

Do this in the same turn, unless the question was trivial or personal (for example, "where is my local clone?"):

- **New page** when the answer is a topic someone will look up again and no page covers it: copy the right template from `templates/` (`page.md`,
  `flow.md`, `component.md` or `decision.md`), keep it to about five minutes of reading, one diagram at most, evidence section at the bottom.
  Set `verified_at` to today's date and the repo's current commit (`git -C <clone> rev-parse HEAD`), and list the `sources[].paths` the claims rest on.
- **Update an existing page** when it covers the topic but was incomplete or wrong. Change only what you checked, keep its structure, and re-stamp
  `verified_at` **only if you re-verified all of the page's claims**; otherwise leave the stamp and say in the page which parts are newly checked.
- **`kb/doc-vs-code.md`** for each contradiction you found (what the doc says, what the code does, where each was seen, who to ask).
- **`kb/open-questions.md`** for each gap (the question, why it matters, who to ask).
- **`kb/glossary.md`** for a term the team uses that the glossary lacks.
- If a page was a placeholder, replace its placeholder text and remove `status: placeholder`; the page then needs `sources`, `verified_at` and `evidence`.

Then run `node scripts/build-index.mjs` and `node scripts/lint-kb.mjs`, fix what they report, and add a line under `## Unreleased` in `CHANGELOG.md`
(`Added`, `Updated` or `Corrected`, with the page path). The linter checks structure only; it cannot tell you the claims are true.

Tell the user which pages you added or changed. Offer to commit them on a branch for a teammate to review; do not push or open a pull request unless asked.

## Judgement calls

- **Evidence label of a page** is the weakest label that applies to its main claims. A page that is mostly verified but rests on one inferred step is `inferred`
  unless you separate them into two pages or clearly mark the inferred part in the body.
- **Unsure whether to create a page?** If the answer took you real investigation (more than a quick lookup), someone will need it again: write it.
- **The question is about people or process** that no source records (for example, "who approves releases?"): do not invent an answer; record the question
  and who might know.
- **Never copy secrets, credentials or personal data** into a page, even if you saw them while investigating. Say where they are configured.
