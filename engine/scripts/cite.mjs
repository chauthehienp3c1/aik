#!/usr/bin/env node
// Helper for writing citations: shows numbered lines of a source and finds where a passage is, so line
// numbers, pull request numbers and timestamps are copied from the source instead of remembered.
//   node scripts/cite.mjs show <source-id> [--lines 10-20]           numbered lines of sources/normalized/<id>.md
//   node scripts/cite.mjs find <source-id> "text"                    lines containing the text (case-insensitive)
//   node scripts/cite.mjs code <source-id> <path> [--commit C] [--lines 4-9] [--find "text"]   code in the local clone
// Output ends with the citation locator to use. Writing the quote is still your job: copy it verbatim.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { isMain } from './lib/fs-safe.mjs';
import { loadManifest, loadLocal, resolveWorkspace } from './lib/workspace.mjs';
import { git } from './lib/git.mjs';
import { cliUsage } from './lib/cli-hint.mjs';

const USAGE = cliUsage(`Usage:
  node scripts/cite.mjs show <source-id> [--lines 10-20] [--workspace DIR]
  node scripts/cite.mjs find <source-id> "text" [--workspace DIR]
  node scripts/cite.mjs code <source-id> <path> [--commit HASH] [--lines 4-9] [--find "text"] [--workspace DIR]`);

const lineRange = (s, max) => {
  const m = /^(\d+)(?:-(\d+))?$/.exec(s ?? '');
  if (!m) throw new Error('--lines must look like 10-20');
  const a = Number(m[1]);
  const b = m[2] ? Number(m[2]) : a;
  if (a < 1 || b < a) throw new Error('--lines range is not valid');
  return [a, Math.min(b, max)];
};

function main() {
  let args;
  try { args = parseArgs({ options: { workspace: { type: 'string' }, lines: { type: 'string' }, commit: { type: 'string' }, find: { type: 'string' }, help: { type: 'boolean' } }, allowPositionals: true, strict: true }); } catch (e) { console.error(`${e.message}\n\n${USAGE}`); process.exit(1); }
  const [cmd, id, third] = args.positionals;
  if (args.values.help || !cmd || !id) { console.log(USAGE); process.exit(args.values.help ? 0 : 1); }
  const ws = resolveWorkspace(args.values.workspace);
  const manifest = loadManifest(ws);
  const src = manifest.sources.find((s) => s.id === id);
  if (!src) throw new Error(`no source "${id}" in sources/manifest.yaml`);

  if (cmd === 'code') {
    if (src.type !== 'repo') throw new Error(`"${id}" is a ${src.type} source; use show or find`);
    if (!third) throw new Error('give a path inside the repo');
    if (/(^|\/)\.\.(\/|$)/.test(third) || third.startsWith('/')) throw new Error('path must be relative, without ".."');
    const root = loadLocal(ws).repo_paths[id];
    if (!root || !fs.existsSync(root)) throw new Error(`no local clone of "${id}" in .atlas/local.yaml`);
    const commit = args.values.commit ?? git(['rev-parse', '--short=7', 'HEAD'], { cwd: root }).trim();
    if (!/^[0-9a-f]{7,64}$/.test(commit)) throw new Error('--commit must be a hex commit hash');
    const lines = git(['show', `${commit}:${third}`], { cwd: root }).replace(/\n$/, '').split('\n');
    const needle = args.values.find?.toLowerCase();
    const [a, b] = args.values.lines ? lineRange(args.values.lines, lines.length) : [1, lines.length];
    lines.forEach((l, i) => { const n = i + 1; if (n >= a && n <= b && (!needle || l.toLowerCase().includes(needle))) console.log(`${String(n).padStart(5)} | ${l}`); });
    console.log(`\nCitation head: [${id}@${commit}] ${third}:<first>-<last>   (the page's verified_at.commit must be ${commit})`);
    return;
  }

  const file = path.join(ws, src.normalized ?? `sources/normalized/${id}.md`);
  if (!fs.existsSync(file)) throw new Error(`${path.relative(ws, file)} does not exist; ingest the source first`);
  const lines = fs.readFileSync(file, 'utf8').replace(/\n$/, '').split('\n');
  const heads = [];
  lines.forEach((l, i) => { const m = /^##\s+#(\d+)\b/.exec(l); if (m) heads.push([i, m[1]]); });
  const ts = (l) => [...l.matchAll(/\[((?:\d{1,2}:)?\d{2}:\d{2})\]/g)].map((m) => m[1]);
  const locator = (i) => {
    if (src.type === 'github-pr') { const h = [...heads].reverse().find(([at]) => at <= i); return h ? `#${h[1]}` : `L${i + 1}`; }
    if (src.type === 'transcript' && ts(lines[i]).length) return `@${ts(lines[i])[0].split(':').length === 2 ? `00:${ts(lines[i])[0]}` : ts(lines[i])[0]}`;
    return `L${i + 1}`;
  };
  if (cmd === 'show') {
    const [a, b] = args.values.lines ? lineRange(args.values.lines, lines.length) : [1, lines.length];
    for (let n = a; n <= b; n++) console.log(`${String(n).padStart(5)} | ${lines[n - 1]}`);
    return;
  }
  if (cmd === 'find') {
    if (!third) throw new Error('give the text to look for');
    const needle = third.toLowerCase();
    let hits = 0;
    lines.forEach((l, i) => { if (l.toLowerCase().includes(needle)) { hits++; console.log(`${String(i + 1).padStart(5)} | ${locator(i).padEnd(10)} | ${l.length > 160 ? `${l.slice(0, 157)}...` : l}`); } });
    console.log(hits ? `\n${hits} hit(s). Cite as: [${id}] <locator> "<verbatim quote>"  (locator = L<line>, #<pr> or @<time>)` : '\nNo hits. If the source does not say it, do not write it: add a question to kb/open-questions.md.');
    return;
  }
  console.log(USAGE);
  process.exit(1);
}

if (isMain(import.meta.url)) {
  try { main(); } catch (e) { console.error(`error: ${e.message}`); process.exit(1); }
}
