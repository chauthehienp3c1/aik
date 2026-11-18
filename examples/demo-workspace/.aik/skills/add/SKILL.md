---
name: aik-add
description: Brings new material into the team knowledge base after you confirm what will be added and where it will be stored. Use when someone wants to add, import or register sources, documents, pages or repositories, or types /aik-add.
disable-model-invocation: true
---

# Aik add

**Confirm first:** say which workspace, what will be ingested, and that ingested text is committed to the repository. Wait for explicit confirmation before any write.

**Standards:** When `standards_dir` is present in `aik resolve --json`, read `standards_dir/playbooks/knowledge-work/playbook.md` first; otherwise follow `AGENTS.md`.

This is the everyday name for bringing material in. Follow `.aik/skills/ingest/SKILL.md` in the resolved workspace exactly — same steps, same scripts — with the person's request as input.