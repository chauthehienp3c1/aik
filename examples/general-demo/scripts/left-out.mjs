#!/usr/bin/env node
// List the blocks of an artifact's original that the artifact does not cite, mechanically: no model involved.
// Writes work/<ID>/left-out-<artifact>.md next to the artifact, so the owner can see what was cut before approving it.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { isMain } from './lib/fs-safe.mjs';
import { loadConfig, resolveWorkspace } from './lib/workspace.mjs';
import { resolveLifecycle } from './lib/lifecycle.mjs';
import { listWork, isArtifact, leftOutFile } from './lib/work.mjs';
import { computeLeftOut, renderLeftOut } from './lib/left-out.mjs';
import { cliUsage } from './lib/cli-hint.mjs';
import { lockOrExit } from './lib/workspace-lock.mjs';

const USAGE = cliUsage(`Usage: node scripts/left-out.mjs <work/ID/kind.md> [--workspace <dir>] [--check]

For a slim artifact (frontmatter derived_from: <source id>): splits the original into blocks (paragraphs, list
items, table rows, code blocks), marks the blocks the artifact's citations point at, and writes the rest to
work/<ID>/left-out-<artifact>.md in three piles:
  - states an obligation, a limit or a number ("must", "no more than", "22:00", "15%")   read these first
  - repeats wording that is cited
  - other
The piles come from word patterns and overlap counts, not from understanding: a rule can sit in the "other"
pile if it is phrased without a cue word, so the completeness check (aik-verify, second agent) reads every block.
  --check   do not write; exit 1 if the list is missing or out of date`);

function main() {
  let args;
  try { args = parseArgs({ options: { workspace: { type: 'string' }, check: { type: 'boolean' }, help: { type: 'boolean' } }, allowPositionals: true, strict: true }); } catch (e) { console.error(`${e.message}\n\n${USAGE}`); process.exit(1); }
  if (args.values.help || args.positionals.length !== 1) { console.log(USAGE); process.exit(args.values.help ? 0 : 1); }
  const ws = resolveWorkspace(args.values.workspace);
  const rel = path.relative(ws, path.resolve(ws, args.positionals[0])).split(path.sep).join('/');
  const lc = resolveLifecycle(loadConfig(ws));
  const art = listWork(ws, lc).find((a) => a.rel === rel);
  if (!art || !isArtifact(art) || !art.data) throw new Error(`${rel} is not a readable work artifact`);
  const r = computeLeftOut(ws, art);
  if (r.problems.length) { console.error(`Cannot compute the left-out list for ${rel}:\n  ${r.problems.join('\n  ')}\nFix these first (node scripts/lint-work.mjs).`); process.exit(1); }
  if (!args.values.check) lockOrExit(ws, 'left-out');
  const text = renderLeftOut(art, r);
  const file = path.join(ws, 'work', art.id, leftOutFile(art.file));
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  if (args.values.check) {
    if (current !== text) { console.error(`work/${art.id}/${leftOutFile(art.file)} is ${current === null ? 'missing' : 'out of date'}. Run: node scripts/left-out.mjs ${rel}`); process.exit(1); }
    console.log(`${leftOutFile(art.file)} is up to date.`);
    return;
  }
  if (current !== text) fs.writeFileSync(file, text);
  const t = r.totals;
  console.log(`${rel}: cites ${t.cited} of ${t.blocks} blocks of "${r.id}". Not cited: ${r.uncited.length} blocks (${r.piles.cues.length} look like a rule, limit or number; ${r.piles.repeats.length} repeat cited wording; ${r.piles.other.length} other). Wrote work/${art.id}/${leftOutFile(art.file)}.`);
}

if (isMain(import.meta.url)) {
  try { main(); } catch (e) { console.error(`error: ${e.message}`); process.exit(1); }
}
