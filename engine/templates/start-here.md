---
title: Start here
summary: Day-one orientation — what this system is, how to run it, and where to go next for your role.
roles: [all]
kind: overview
layer: skim
sources:
  - repo: <source-id>
    paths: [<repo/root/>]
    commit: <hex-commit-hash-for-this-repo>
  - repo: <other-source-id>
    paths: [<other/paths/>]
    commit: <other-repo-head>
verified_at: { date: YYYY-MM-DD, commit: <hex-commit-hash> }
evidence: documented-only
---

# Start here

> Day-one facts only: every command and path below is cited; nothing is invented.

<!-- Skim layer: readable in about five minutes. One diagram at most.
     Fill every section; if a fact is missing, say so and add an open question — do not leave placeholders.
     Link to roles/<role>.md at the end. Delete this comment before you save. -->

## What this is

<Up to five short lines: what the product does, who it is for, and the main moving parts — each cited.> [^1]

## Repositories

| Repository (source id) | What it holds | How you get a clone |
|---|---|---|
| <id> | <as README or manifest states> [^2] | <command or path from README / ingest docs, cited> [^3] |

## Run order

<Numbered steps: dependencies first (config, databases, message buses), then services. Each step is one cited command with what “healthy” looks like.> [^4]

1. <Step — command and smoke check, cited.> [^5]

## Configuration

| Where settings live | What it controls | Evidence |
|---|---|---|
| <path or env file, cited> | <keys or files named in the source> [^6] | [^6] |

## Who to ask

| Topic | Person or team (as a source states) | Evidence |
|---|---|---|
| <area> | <CODEOWNERS line, doc owner, or open question> [^7] | [^7] |

## Your reading path

<One line per role you built paths for; link to roles/<role>.md with why that path matters.> [^8]

- **<Role>**: [Reading path for <role>](../roles/<role>.md) — <one cited reason this order helps that role.> [^9]

## Open questions

<What still blocks a confident day-one run; also on [open-questions](open-questions.md).>

## Evidence

[^1]: [<source-id>@<commit>] <path>:<first>-<last>
[^2]: [<source-id>@<commit>] <path>:<first>-<last>
[^3]: [<source-id>@<commit>] <path>:<first>-<last>
[^4]: [<source-id>@<commit>] <path>:<first>-<last>
[^5]: [<source-id>@<commit>] <path>:<first>-<last>
[^6]: [<source-id>@<commit>] <path>:<first>-<last>
[^7]: [<source-id>@<commit>] <path>:<first>-<last>
[^8]: [<source-id>@<commit>] <path>:<first>-<last>
[^9]: [<source-id>@<commit>] <path>:<first>-<last>