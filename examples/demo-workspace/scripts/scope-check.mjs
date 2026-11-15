#!/usr/bin/env node
// Compare a change with the scope a brief declared: which changed files are inside the declared paths, which are
// outside, and which knowledge pages rest on files the change touches (so they may now be out of date).
// Read-only. The change comes from a pull request (via the gh CLI), a git range in a registered clone, or a file list.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { isMain } from './lib/fs-safe.mjs';
import { loadConfig, loadManifest, loadLocal, resolveWorkspace } from './lib/workspace.mjs';
import { run, git } from './lib/git.mjs';
import { splitFrontmatter } from './lib/frontmatter.mjs';
import { listPages, isPlaceholder, isGenerated } from './lib/kb.mjs';
import { pathsOverlap } from './check-stale.mjs';
import { cliUsage } from './lib/cli-hint.mjs';

const USAGE = cliUsage(`Usage: node scripts/scope-check.mjs <work/ID/brief-role.md> (--pr <number> --repo <owner/name> | --range <base..head> --source <repo-source-id> | --files a,b,c)
                                    [--workspace <dir>] [--json]

Reads the paths: a brief declares in its frontmatter, takes the files the change touched, and reports:
  - changed files outside the declared paths (scope creep, or a brief that was too narrow: either way, a person decides)
  - declared paths nothing in the change touched (planned work that did not happen, or a brief that was too wide)
  - knowledge pages (kb/) whose sources.paths overlap the change: they may need atlas-refresh after it merges
--pr     reads the changed files with "gh pr view" (read-only; needs gh logged in)
--range  reads them with "git diff --name-only" in the local clone registered for --source in .atlas/local.yaml
--files  a comma-separated list (for tests, or a change you describe by hand)
Exit status: 0 nothing outside scope and no kb page touched, 2 something to look at, 1 error.
Does NOT judge whether a change is correct, or whether an out-of-scope file matters: it only compares paths.`);

const REF = /^[A-Za-z0-9._/~^@{}-]+(?:\.\.\.?[A-Za-z0-9._/~^@{}-]+)?$/;

export function changedFilesFromPr(number, repo) {
  if (!/^\d{1,9}$/.test(number)) throw new Error('--pr must be a pull request number');
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo ?? '')) throw new Error('--repo must look like owner/name');
  const out = run('gh', ['pr', 'view', number, '--repo', repo, '--json', 'files,title,number'], { timeout: 60000 });
  const j = JSON.parse(out);
  return { files: (j.files ?? []).map((f) => f.path), label: `pull request #${j.number ?? number} of ${repo}` };
}

export function changedFilesFromRange(ws, sourceId, range) {
  if (!REF.test(range) || range.startsWith('-')) throw new Error('--range must be a git range like main..feature (no spaces or leading dash)');
  const clone = loadLocal(ws).repo_paths?.[sourceId];
  if (!clone || !fs.existsSync(clone)) throw new Error(`no local clone of "${sourceId}" in .atlas/local.yaml`);
  const out = git(['-C', clone, 'diff', '--name-only', range, '--']);
  return { files: out.split('\n').filter(Boolean), label: `${range} in ${sourceId}` };
}

const norm = (p) => p.replace(/\\/g, '/').replace(/^\.\//, '');

export function scopeCheck(ws, artifactRel, files, { sourceId } = {}) {
  const abs = path.join(ws, artifactRel);
  if (!/^work\/[^/]+\/[^/]+\.md$/.test(artifactRel) || !fs.existsSync(abs)) throw new Error('give an existing artifact like work/PEB-42/brief-developer.md');
  const { data } = splitFrontmatter(fs.readFileSync(abs, 'utf8'));
  const declared = Array.isArray(data?.paths) ? data.paths.map(norm) : [];
  if (!declared.length) throw new Error(`${artifactRel} declares no paths: add paths: [src/..., ...] to its frontmatter (the files the work is expected to touch), or there is nothing to compare with`);
  const changed = [...new Set(files.map(norm))].sort();
  const inside = pathsOverlap(changed, declared);
  const outside = changed.filter((f) => !inside.includes(f));
  const untouched = declared.filter((p) => pathsOverlap(changed, [p]).length === 0);

  const manifest = loadManifest(ws);
  const repoIds = new Set(manifest.sources.filter((s) => s.type === 'repo').map((s) => s.id));
  const pagesTouched = [];
  for (const page of listPages(ws)) {
    if (!page.data || isPlaceholder(page) || isGenerated(page)) continue;
    const hits = new Set();
    for (const s of page.data.sources ?? []) {
      if (!s.repo || !repoIds.has(s.repo) || (sourceId && s.repo !== sourceId) || !Array.isArray(s.paths)) continue;
      for (const h of pathsOverlap(changed, s.paths)) hits.add(h);
    }
    if (hits.size) pagesTouched.push({ page: page.rel, files: [...hits].sort() });
  }
  return { artifact: artifactRel, declared, changed, inside, outside, untouched, pagesTouched };
}

export function render(r, label) {
  const out = [`Scope check of ${label} against ${r.artifact}`, ''];
  out.push(`${r.changed.length} file(s) changed; ${r.inside.length} inside the declared paths, ${r.outside.length} outside.`);
  if (r.outside.length) { out.push('', 'Outside the declared scope:', ...r.outside.map((f) => `  ${f}`)); }
  if (r.untouched.length) { out.push('', 'Declared but not touched by the change:', ...r.untouched.map((p) => `  ${p}`)); }
  if (r.pagesTouched.length) {
    out.push('', 'Knowledge pages resting on files this change touches (refresh them after it merges, never from the brief):');
    for (const p of r.pagesTouched) out.push(`  ${p.page}  (${p.files.slice(0, 3).join(', ')}${p.files.length > 3 ? ', ...' : ''})`);
  }
  out.push('', 'This compares paths only. Whether an out-of-scope file matters is for a person to decide; if it is a mismatch, raise a finding (node scripts/findings.mjs new).');
  return out.join('\n');
}

function main() {
  let args;
  try { args = parseArgs({ options: { workspace: { type: 'string' }, pr: { type: 'string' }, repo: { type: 'string' }, range: { type: 'string' }, source: { type: 'string' }, files: { type: 'string' }, json: { type: 'boolean' }, help: { type: 'boolean' } }, allowPositionals: true, strict: true }); } catch (e) { console.error(`${e.message}\n\n${USAGE}`); process.exit(1); }
  const v = args.values;
  if (v.help || args.positionals.length !== 1) { console.log(USAGE); process.exit(v.help ? 0 : 1); }
  const ws = resolveWorkspace(v.workspace);
  loadConfig(ws, { check: false });
  const modes = [v.pr, v.range, v.files].filter((x) => x !== undefined).length;
  if (modes !== 1) throw new Error('give exactly one of --pr (with --repo), --range (with --source) or --files');
  let change;
  if (v.pr !== undefined) change = changedFilesFromPr(v.pr, v.repo);
  else if (v.range !== undefined) { if (!v.source) throw new Error('--range needs --source <repo-source-id>'); change = changedFilesFromRange(ws, v.source, v.range); }
  else change = { files: v.files.split(',').map((s) => s.trim()).filter(Boolean), label: 'the listed files' };
  const rel = path.relative(ws, path.resolve(ws, args.positionals[0])).split(path.sep).join('/');
  const r = scopeCheck(ws, rel, change.files, { sourceId: v.source });
  console.log(v.json ? JSON.stringify(r, null, 2) : render(r, change.label));
  process.exit(r.outside.length || r.pagesTouched.length ? 2 : 0);
}

if (isMain(import.meta.url)) {
  try { main(); } catch (e) { console.error(`error: ${e.message}`); process.exit(1); }
}
