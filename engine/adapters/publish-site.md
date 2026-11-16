# publish-site adapter

**Not an ingest adapter.** This key is only for **publishing** the knowledge base to a website (for example GitHub Pages) using a skill or tool your team maintains.

When `aik.config.yaml` sets a team provider for `publish-site` (`skill:…`, `mcp:…` or `cli:…`), `aik publish site` **does not** choose a Docusaurus template, stage npm, or deploy. It only:

1. Runs the same checks as any publish (`lint-kb`, secrets scan).
2. Writes a Markdown export (like `aik publish markdown`) under `_site-handover/` by default, plus `sidebars.generated.json` and `aik-publish-index.json`.
3. Prints a handover: adapter name, export folder, workspace path, and (for a skill) which `SKILL.md` to follow.

Your team's publisher owns build, preview, and deploy.

## Skill contract

Put the skill under `adapters/<name>/` with frontmatter:

```yaml
---
provides: [site.publish]
---
```

Then:

```bash
aik adapters set publish-site skill:<name>
```

After `aik publish site`, an agent should read that skill and use the export folder it prints.