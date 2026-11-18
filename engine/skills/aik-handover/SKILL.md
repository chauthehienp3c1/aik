---
name: aik-handover
description: Records what someone can explain about work they are handing over; the owner still signs at a terminal. Use when someone wants to prove they understand a document or change, says handover or own, or types /aik-handover.
disable-model-invocation: true
---

# Aik handover

**Confirm first:** name the workspace, the target being handed over, and that answers will be written and must be signed in a terminal. Wait for confirmation before writing.

**Standards:** When `standards_dir` is present in `aik resolve --json`, read `standards_dir/playbooks/change-and-versioning/playbook.md` first; otherwise follow `AGENTS.md`.

Follow `.aik/skills/own/SKILL.md` in the resolved workspace. Never run `node scripts/own.mjs sign` for the person.