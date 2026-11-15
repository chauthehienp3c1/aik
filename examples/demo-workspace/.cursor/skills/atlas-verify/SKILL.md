---
name: atlas-verify
description: Has a separate, independent agent check every statement and every diagram box and arrow of a knowledge-base page against the exact source text it cites, removes or turns into questions whatever is not supported, and records the pass on the page. Use when a page is about to be proposed for commit (atlas-onboard, atlas-ask and atlas-refresh run it), when someone asks to verify or fact-check a page, or when a page's review banner says the second-agent check is missing or out of date.
disable-model-invocation: true
---

# Atlas verify

A script can check that a citation points at something real and that a quote is verbatim. It cannot check that the quote *supports the sentence* it is attached to: that the
number was not changed, the direction not reversed, a cause not added, "can" not turned into "does". That is the gap a language model falls into most easily, because its
paraphrases read as faithful. This skill closes it with a second reader who has seen only the page and the cited text.

**Why the writer cannot be the checker.** The agent that wrote a page remembers what it meant, so it reads its own sentences charitably and fills gaps with what it already believes.
A checker with no access to that reasoning has only the page and the sources, which is exactly the position of the reader who will be misled. So: a separate agent, a fresh context, no hints.

## Before you start

1. The page must pass the script checks. Run `node scripts/lint-kb.mjs` and fix errors on the page first: a verifier's time is wasted on citations that do not resolve.
2. Every code repository the page cites must have a local clone registered in `.atlas/local.yaml`, because the packet shows the cited code. If the packet cannot be built, say which clone is missing and stop; do not skip the check.
3. You need to be able to start a separate agent with a fresh context (in Cursor: a subagent via the Task tool). If you cannot, **stop and say so**. Leave the page unverified (its banner will say "not done"); do not verify it yourself, and do not run
   `verify-stamp.mjs` with a report you wrote. An honest "not verified" is worth more than a self-signed pass.

## Steps

1. **Build the packet.** `node scripts/verify-packet.mjs kb/<page>.md` writes `.atlas/verify/<name>.packet.md`: the one-line summary, every cited statement with the cited source text beside it (cited lines marked, a few
   lines of context around them), and every diagram box and arrow with the statements that are supposed to back it. Note the packet path.
2. **Launch the verifier**: one new subagent, a capable model (a different model from the one that wrote the page is better if you can choose). Give it only this, with the packet path filled in:

   > Read `.cursor/skills/atlas-verify/verifier-brief.md` and follow it exactly. Your packet is `.atlas/verify/<name>.packet.md`. Write your report to `.atlas/verify/<name>.report.json`. You may read only the files the packet names. Reply with a two-line summary of your counts.

   Give it nothing else: not the conversation, not your notes, not other pages, not which statements you are unsure about, not how many problems to expect. Any of those lets your reasoning leak into the check.
3. **Read the report** (`.atlas/verify/<name>.report.json`). Do not edit it. For every item that is not `supported`:
   - A statement: **remove it**, or if the question it raises matters, **turn it into a question** on `kb/open-questions.md` ("the sources say X; they do not say Y; who knows?"). Do not soften the wording and keep it: a hedged claim that is still unsupported is still unsupported.
     Do not "fix" it by rewording to match the quote unless the reworded statement says no more than the quote does.
   - A diagram box or arrow: remove it from the diagram (and the cited table or list that names it, if that was the only backing).
   - The summary line: rewrite it to say only what the supported statements say.
4. **Run again from the top** (lint, `node scripts/sync-status.mjs`, a new packet, a **new** verifier agent) after any change, because the check applies to the exact page text. Repeat until every item is `supported`. If the same item keeps failing after three rounds, stop and tell the user which
   statement and why; do not argue it through.
5. **Stamp** only when every item is supported: `node scripts/verify-stamp.mjs kb/<page>.md --report .atlas/verify/<name>.report.json`. It re-builds the packet and refuses a report that is for different text, misses an item, or has any verdict other than `supported`. Then
   `node scripts/sync-status.mjs`, `node scripts/build-index.mjs`, `node scripts/lint-kb.mjs`.
6. **Tell the user** how many items were checked, what was removed or turned into questions, and that the page is **not yet human-reviewed** (a teammate runs `node scripts/review.mjs kb/<page>.md`; you never do).

## What a pass means, and what it does not

A pass means: a separate reader found each statement stated by the cited text and each diagram element backed by a cited statement, at the time of the check, for this exact page text. It does not mean the page is true: the verifier can misjudge a paraphrase in either direction
(it will sometimes accept a subtle overreach and sometimes reject a correct statement); the source itself can be wrong (that is what the trust order and `kb/doc-vs-code.md` are for); and nothing checks what the page leaves out. The banner under each page says what was and was not done; do not
say more than it does.

Editing a page after the pass changes its hash, so the banner then says "changed since": run this skill again rather than leaving a stale stamp.
