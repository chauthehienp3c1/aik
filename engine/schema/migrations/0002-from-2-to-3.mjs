// Schema 2 -> 3 (engine 0.3.0): the working agreement.
//   1. atlas.config.yaml gets a commented-out `lifecycle:` block. It is comments only: nothing changes until the team
//      uncomments something, and the engine's defaults apply to a config without the block.
//   2. work/ and findings/ are created (empty, with a short README in work/). Nothing is written into them.
//   3. kb/doc-vs-code.md is now a view generated from findings/. A page a team wrote by hand is NOT rewritten or replaced:
//      it is listed so the team can raise each item as a finding and then switch to the generated page. An untouched
//      placeholder is handled by the placeholder refresh in `atlas upgrade`, not here.
// It rewrites no team content. Workflows need no change: lint-kb now also runs lint-work, and the weekly check lists open findings.
import fs from 'node:fs';
import path from 'node:path';
import { safeJoin } from '../../scripts/lib/fs-safe.mjs';
import { splitFrontmatter } from '../../scripts/lib/frontmatter.mjs';
import { listFindings, writeGeneratedViews, DOC_VS_CODE } from '../../scripts/lib/findings.mjs';

const LIFECYCLE_BLOCK = `
# Working agreement (engine 0.3.0). The stages, artifact kinds, tiers and word budgets in WORKING-AGREEMENT.md are the
# engine's defaults and apply as they are. To change them, uncomment and edit; anything you leave out keeps its default.
# Overrides merge per kind and per setting. See docs/lifecycle.md in the engine for every setting.
#
# lifecycle:
#   budgets: { human_words: 300, brief_words: 600 }
#   tiers:
#     high_triggers:
#       - a contract, schema or event that other teams or systems consume changes
#       - money moves
#   kinds:
#     story:
#       sections: [Objective, In scope, Out of scope, Acceptance criteria, Open questions]
#     spike:                         # a new kind: needs a stage and sections, and templates/work/spike.md
#       stage: discover
#       owner_role: tech-lead
#       sections: [Question, Findings, Open questions]
#     release-note:
#       enabled: false               # switch a default kind off
`;

export async function migrate({ workspace }) {
  const actions = [];

  const cfgFile = safeJoin(workspace, 'atlas.config.yaml');
  const cfg = fs.readFileSync(cfgFile, 'utf8');
  if (!/^#?\s*lifecycle:/m.test(cfg)) {
    fs.writeFileSync(cfgFile, cfg.replace(/\n*$/, '\n') + LIFECYCLE_BLOCK);
    actions.push('atlas.config.yaml: added a commented-out lifecycle block (the engine defaults apply; nothing changed)');
  }

  for (const dir of ['work', 'findings']) {
    const abs = safeJoin(workspace, dir);
    if (!fs.existsSync(abs)) { fs.mkdirSync(abs, { recursive: true }); actions.push(`${dir}/: created (empty)`); }
  }
  const readme = safeJoin(workspace, 'work', 'README.md');
  if (!fs.existsSync(readme) && fs.readdirSync(path.join(workspace, 'work')).length === 0) {
    fs.writeFileSync(readme, '# Work\n\nOne folder per work item: `work/<ID>/`. See [`WORKING-AGREEMENT.md`](../WORKING-AGREEMENT.md) for what goes in it and how much.\nCreate an artifact with `node scripts/work.mjs new <kind> <ID> --owner "Name"`; check with `node scripts/lint-work.mjs`.\n');
    actions.push('work/README.md: added');
  }
  const keep = safeJoin(workspace, 'findings', '.gitkeep');
  if (!fs.existsSync(keep) && fs.readdirSync(path.join(workspace, 'findings')).length === 0) fs.writeFileSync(keep, '');

  const dvc = path.join(workspace, DOC_VS_CODE);
  let data = null;
  let hasText = false;
  if (fs.existsSync(dvc)) {
    try { data = splitFrontmatter(fs.readFileSync(dvc, 'utf8')).data; } catch { data = {}; }
    hasText = data?.status !== 'placeholder' && data?.generated !== 'findings';
  }
  if (hasText) {
    actions.push(`NEEDS ATTENTION: ${DOC_VS_CODE} is hand-written, so it was left exactly as it is. It is now meant to be generated from findings/. To convert it: raise each mismatch it lists as a finding (node scripts/findings.mjs new ... with both sides cited), then replace the page with the generated view (node scripts/findings.mjs index, after removing the old page). Until then lint-work warns "doc-vs-code-handwritten" and findings/index.md is the register.`);
  }
  if (listFindings(workspace).length) writeGeneratedViews(workspace, { docVsCode: !hasText });
  actions.push('work/ and findings/: no existing team content was changed');
  return actions;
}
