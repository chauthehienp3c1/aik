---
name: example-site-publish
description: Example team skill that consumes aik handover.json. Not installed into workspaces; copy the pattern into adapters/<name>/.
provides:
  - site.publish
---

# Example site publish handover consumer

Read `handover.json` from the bundle directory aik printed (`export_dir`).

1. Load `handover.json` and list `counts.published`, `left_out`, and `nav`.
2. For each `pages[]` entry, open `pages/<rel>` under the bundle (processed Markdown).
3. Map `nav` and `sidebar` into your static site generator; aik does not choose a template.
4. Build and deploy using your own tooling (GitHub Pages, S3, etc.).

aik's "never deploy" rule applies only to `aik publish site --deploy`, not to this skill.