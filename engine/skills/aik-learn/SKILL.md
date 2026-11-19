---
name: aik-learn
description: Helps someone learn the team's material through orientation, guided questions or cited documentation of registered parts. Use when someone wants to learn, catch up, get oriented or explore what to ask, or types /aik-learn.
disable-model-invocation: true
---

# Aik learn

**Standards:** When `standards_dir` is present in `aik resolve --json`, read `standards_dir/playbooks/knowledge-work/playbook.md` first; otherwise follow `AGENTS.md`.

**Writing:** every page, answer and document follows *Write as an expert practitioner* (`standards_dir/playbooks/knowledge-work/playbook.md`, section 12): a senior practitioner's writing, shaped by what this page's reader needs (a newcomer catching up or a member looking something up) and not by a template, leaving out what was not found in derived content and keeping process talk out of the prose. Grounding still wins over style.

Pick one path unless the input already names it. Work out the person's field and role from what they typed and from the workspace (`knowledge.field`, `knowledge.audience`, the sources); state the inference in ONE line when it changes the path, so they can correct it, and do not ask for a role from a fixed list.

Paths:

| Choice | When | Follow |
|---|---|---|
| **Get oriented** | A new member or someone returning needs a reading path for their job | `.aik/skills/onboard/SKILL.md` |
| **Explore questions** | They read the orientation but do not know what to ask next | `.aik/skills/explore/SKILL.md` |
| **Document the code** | Registered code parts need cited pages or a map (**when profile is software** only) | `.aik/skills/learn-code/SKILL.md` |

When the input is a repository path, service name or `kb/system/…`, go straight to **Document the code** (software profile only). When they describe their job or say "onboard", go to **Get oriented**. When they say they are stuck after reading, go to **Explore questions**. Otherwise show ONE `AskQuestion` card: **Get oriented** first (Recommended). Omit **Document the code** when `knowledge.profile` is `general`.