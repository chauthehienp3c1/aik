// Schema 1 -> 2 (engine 0.2.0): grounding.
//   1. atlas.config.yaml gets a `grounding:` block (inference: forbid, the strict default).
//   2. sources/manifest.yaml gets schema_version 2 and a normalized_hash per source, so quotes in citations are
//      checked against a normalized file that is known not to have been edited since ingest. For sources ingested
//      before this version the hash is taken from the file as it is now (trust on first use): say so in review.
//   3. .gitignore ignores .atlas/verify/ (verification packets and reports; regenerated, never committed).
// It reports, but does not change, pages that will now fail lint-kb: statements with no citation, and inferred
// pages under strict mode. Citing sources is judgement work that a script must not invent.
import fs from 'node:fs';
import path from 'node:path';
import { loadManifest, saveManifest } from '../../scripts/lib/workspace.mjs';
import { normalizedHash, parseFootnotes } from '../../scripts/lib/citations.mjs';
import { listPages, isPlaceholder } from '../../scripts/lib/kb.mjs';
import { safeJoin } from '../../scripts/lib/fs-safe.mjs';

const GROUNDING_BLOCK = `
# Grounding (engine 0.2.0). inference: forbid (default) keeps statements that go beyond the sources out of kb/ pages:
# they become questions in kb/open-questions.md instead. Set it to "label" only if the team wants labelled inferences.
grounding:
  inference: forbid
`;

export async function migrate({ workspace }) {
  const actions = [];

  const cfgFile = safeJoin(workspace, 'atlas.config.yaml');
  const cfg = fs.readFileSync(cfgFile, 'utf8');
  if (!/^grounding:/m.test(cfg)) {
    fs.writeFileSync(cfgFile, cfg.replace(/\n*$/, '\n') + GROUNDING_BLOCK);
    actions.push('atlas.config.yaml: added grounding.inference: forbid (strict mode on)');
  }

  const manifest = loadManifest(workspace, { check: false });
  let touched = false;
  if (Number(manifest.schema_version) < 2) { manifest.schema_version = 2; touched = true; }
  let hashed = 0;
  for (const s of manifest.sources) {
    if (s.normalized_hash) continue;
    const rel = s.normalized ?? `sources/normalized/${s.id}.md`;
    let abs;
    try { abs = safeJoin(workspace, rel); } catch { continue; }
    if (!fs.existsSync(abs)) { actions.push(`sources/manifest.yaml: "${s.id}" has no normalized file at ${rel}; re-ingest it, then citations to it can be checked`); continue; }
    s.normalized_hash = normalizedHash(fs.readFileSync(abs, 'utf8'));
    hashed++;
    touched = true;
  }
  if (touched) {
    saveManifest(workspace, manifest);
    actions.push(`sources/manifest.yaml: schema_version 2${hashed ? `; recorded normalized_hash for ${hashed} source(s) from the files as they are now (trust on first use: if a normalized file was edited by hand before this upgrade, re-ingest it from the original)` : ''}`);
  }

  const giFile = path.join(workspace, '.gitignore');
  const gi = fs.existsSync(giFile) ? fs.readFileSync(giFile, 'utf8') : '';
  if (!/^\/?\.atlas\/verify\/?\s*$/m.test(gi)) {
    fs.writeFileSync(giFile, `${gi.replace(/\n*$/, '\n')}\n# Verification packets and reports (atlas-verify): regenerated, not committed.\n.atlas/verify/\n`);
    actions.push('.gitignore: added .atlas/verify/');
  }

  const needCitations = [];
  const inferred = [];
  for (const page of listPages(workspace)) {
    if (page.error || !page.data || isPlaceholder(page)) continue;
    if (parseFootnotes(page.body).defs.length === 0) needCitations.push(page.rel);
    if (page.data.evidence === 'inferred') inferred.push(page.rel);
  }
  if (needCitations.length) actions.push(`NEEDS ATTENTION: ${needCitations.length} filled-in page(s) have no citations and will fail lint-kb until each statement cites a source (run /atlas-refresh): ${needCitations.join(', ')}`);
  if (inferred.length) actions.push(`NEEDS ATTENTION: ${inferred.length} page(s) are marked evidence: inferred, which strict mode does not allow: ${inferred.join(', ')}. Turn the inferences into questions in kb/open-questions.md (or set grounding.inference: label)`);
  if (!needCitations.length && !inferred.length) actions.push('kb/: no filled-in pages needed changes');
  return actions;
}
