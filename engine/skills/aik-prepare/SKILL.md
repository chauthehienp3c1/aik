---
name: aik-prepare
description: Prepares someone to start work by shortening long material or pulling a role-specific brief from an approved story. Use when someone wants to prepare, shorten, shape or brief before starting, or types /aik-prepare.
disable-model-invocation: true
---

# Aik prepare

**Standards:** When `standards_dir` is present in `aik resolve --json`, read `standards_dir/playbooks/engineering-artifacts/playbook.md` first; otherwise follow `AGENTS.md`.

Pick one path unless the input already names it. Work out the person's field and role from what they typed, the story and the workspace (`knowledge.field`, `knowledge.audience`, the sources); state the inference in ONE line when it changes the brief, so they can correct it, and do not ask for a role from a fixed list.

Paths:

| Choice | When | Follow |
|---|---|---|
| **Shorten this material** | A long requirement, story or document needs a cited one-screen summary | `.aik/skills/shape/SKILL.md` |
| **Prepare me to start** | An approved story exists and someone needs what their job requires | `.aik/skills/brief/SKILL.md` |

When the input clearly names a story id or says "brief", go straight to **brief**. When it says "shape", "shorten" or points at a long doc, go to **shape**. Otherwise show ONE `AskQuestion` card with the two choices above (Recommended first: match the shortest description of their request).