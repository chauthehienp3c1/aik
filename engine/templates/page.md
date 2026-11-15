---
title: <Specific title, e.g. "Refund rules">
summary: <One line: what this page tells the reader, and when to use it.>
roles: [developer]            # who needs this: developer, tech-lead, ba-product, designer, qa, or all
sources:
  - repo: <source-id>         # an id from sources/manifest.yaml
    paths: [<path/in/repo/>]  # what the claims rest on; check-stale watches these
verified_at: { date: YYYY-MM-DD, commit: <hex-commit-hash> }   # today, and the repo's HEAD when you checked
evidence: verified            # the weakest label that applies to the main claims: verified | documented-only | inferred
# kind: domain                # optional; otherwise derived from the folder (see AGENTS.md for diagram types per kind)
---

# <Title>

> <The same one-line summary.>

<!-- Readable in about five minutes. Plain language; link terms to the glossary ([order](../glossary.md#order)).
     Keep evidence references out of the body: they go in the Evidence section below.
     Delete this comment, and every other comment in this file, before you save. -->

## <What the reader needs, in the order they need it>

<Short paragraphs. Use a table for comparisons.>

| Option | Used when | Evidence |
|---|---|---|
| ... | ... | Verified |

<!-- One diagram at most, of the type for this page's kind: flowchart (system map, components),
     sequenceDiagram (flows), stateDiagram-v2 (lifecycles), erDiagram (data). About a dozen nodes; split the page beyond that. -->

```mermaid
flowchart LR
  A[Start] --> B[Next step]
```

## Open questions

<Anything you could not find out. Also add it to [open-questions](../open-questions.md), with who to ask and why.>

## Evidence

<!-- One line per finding: label, what was seen, where. Labels: Verified (seen in code, tests or config),
     Documented only (a doc says so, not confirmed), Inferred (reasoning from indirect evidence: state it). -->

- **Verified** - <what you saw>: `<path/to/file.ext>` (<function or lines>)
- **Documented only** - <claim>: <source id or doc name>; not confirmed in code
- **Inferred** - <claim>, because <evidence and reasoning>
