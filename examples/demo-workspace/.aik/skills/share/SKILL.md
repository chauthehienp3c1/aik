---
name: aik-share
description: Builds a one-way copy of the knowledge base to preview or publish, and states who can see the output. Use when someone wants to share, publish or preview the knowledge base, or types /aik-share.
disable-model-invocation: true
---

# Aik share

**Confirm first:** say which workspace, which publish target (website, markdown, Confluence), and who will be able to see the result. Wait for confirmation before generating exports.

**Standards:** When `standards_dir` is present in `aik resolve --json`, read `standards_dir/playbooks/knowledge-work/playbook.md` first; otherwise follow `AGENTS.md`.

Follow `.aik/skills/publish/SKILL.md` in the resolved workspace. Never deploy without the person's explicit step.