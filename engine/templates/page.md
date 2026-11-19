---
title: <Specific title, e.g. "Refund rules">
summary: <One line: what this page tells the reader, and when to use it.>
roles: [all]            # optional audience hint (any word, e.g. auditor, new-hire) or all
sources:                      # every source a footnote below cites, by id from sources/manifest.yaml
  - repo: <source-id>
    paths: [<path/in/repo/>]  # every file a code citation points at must be under one of these; check-stale watches them
  # - markdown: <source-id>   # docs, PDFs, transcripts and PRs are listed the same way (markdown | pdf | transcript | github-pr)
verified_at: { date: YYYY-MM-DD, commit: <hex-commit-hash> }   # today, and the repo's HEAD when you checked; code citations use this commit
evidence: verified            # verified: EVERY statement cites code or git history/PRs. documented-only: at least one rests on a doc or transcript.
# kind: domain                # optional; otherwise derived from the folder (see AGENTS.md for diagram types per kind)
# layer: skim                 # default skim: ~five minutes, one diagram; depth reference pages use layer: depth (templates/service-depth.md)
---

# <Title>

<!-- Optional starting point, not a schema: keep the sections your sources can fill, rename or reorder them to suit the field, and skip the rest. Leave out what the sources do not show: no "not found", "unknown" or "N/A" cells, no empty table, no heading with nothing under it (`lint-kb` rejects them), including Open questions when there are none. Standard: knowledge-work playbook, section 12. -->

> <The same one-line summary.>

<!-- Do not write the review banner that appears under the title: `node scripts/sync-status.mjs` generates it.
     Skim layer (layer: skim or unset): readable in about five minutes. Depth reference pages use layer: depth (no reading-time cap; see templates/service-depth.md).
     Plain language; link terms to the glossary (from kb/system/: [order](../glossary.md#order); from kb/: [order](glossary.md#order)).
     EVERY paragraph, list item and table row ends with a footnote marker like [^1]; the definitions are in "Evidence" below.
     One claim per unit, stated as the source states it. No guesses, no general knowledge about "systems like this": if the
     sources do not say it, it is a question for open-questions.md, not a sentence here.
     Delete this comment, and every other comment in this file, before you save. -->

## <What the reader needs, in the order they need it>

<Short paragraphs, each backed by a footnote.> [^1]

| Option | Used when |
|---|---|
| <what the source shows> [^2] | <when, as the source states it> [^2] |

<!-- One diagram at most, of the type for this page's kind: flowchart (system map, components),
     sequenceDiagram (flows), stateDiagram-v2 (lifecycles), erDiagram (data). About a dozen nodes; split the page beyond that.
     Every box and arrow must be named in a cited statement on this page (an arrow: one statement naming both ends). Draw only what is cited. -->

```mermaid
flowchart LR
  A[Start] --> B[Next step]
```

## Open questions

<Anything you could not find out, as a question. Also add it to [open-questions](../open-questions.md), with who to ask and why.>

## Evidence

<!-- One footnote per citation. Formats (see AGENTS.md, "Grounding"):
     code:       [^1]: [source-id@commit] path/to/file.ext:10-20
     doc / PDF:  [^2]: [source-id] L12-14 "short verbatim quote, at least 20 characters"
     PR:         [^3]: [source-id] #123 "short verbatim quote"
     transcript: [^4]: [source-id] @00:12:31 "short verbatim quote"
     Get locations with: node scripts/cite.mjs show|find|code ... Never write a line number or quote from memory. -->

[^1]: [<source-id>@<commit>] <path/to/file.ext>:<first>-<last>
[^2]: [<source-id>@<commit>] <path/to/file.ext>:<first>-<last>
