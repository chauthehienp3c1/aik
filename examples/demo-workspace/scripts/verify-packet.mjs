#!/usr/bin/env node
// Build the verification packet for one page: the statements, the cited source text for each, and the
// diagram boxes and arrows with the statements that should back them. Handed to a second agent
// (the atlas-verify skill) that has seen none of the writer's reasoning.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { isMain, safeJoin, writeFileEnsured } from './lib/fs-safe.mjs';
import { resolveWorkspace } from './lib/workspace.mjs';
import { buildPacket, buildCompletenessPacket } from './lib/packet.mjs';
import { cliUsage } from './lib/cli-hint.mjs';

const USAGE = cliUsage(`Usage: node scripts/verify-packet.mjs <kb/page.md | work/ID/kind.md> [--completeness] [--workspace <dir>] [--out <file>]

Writes .atlas/verify/<page>.packet.md (git-ignored) and prints its path. Fails, listing why, if the page has
uncited statements, malformed or unresolved citations (including code citations with no local clone registered
in .atlas/local.yaml): a packet is only useful if the cited text can be shown.
  --completeness   for a slim work artifact (derived_from): build the packet that asks a second agent whether anything that
                   changes behaviour, scope or acceptance was dropped from the original (the blocks the artifact does not cite).`);

export function packetPath(ws, pageRel, { completeness = false } = {}) {
  return safeJoin(ws, '.atlas', 'verify', `${pageRel.replace(/^kb\//, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/-md$/, '')}${completeness ? '.completeness' : ''}.packet.md`);
}

function main() {
  let args;
  try { args = parseArgs({ options: { workspace: { type: 'string' }, out: { type: 'string' }, completeness: { type: 'boolean' }, help: { type: 'boolean' } }, allowPositionals: true, strict: true }); } catch (e) { console.error(`${e.message}\n\n${USAGE}`); process.exit(1); }
  if (args.values.help || args.positionals.length !== 1) { console.log(USAGE); process.exit(args.values.help ? 0 : 1); }
  const ws = resolveWorkspace(args.values.workspace);
  const rel = path.relative(ws, path.resolve(ws, args.positionals[0])).split(path.sep).join('/');
  if (!/^(kb\/.+|work\/[^/]+\/[^/]+)\.md$/.test(rel)) throw new Error('give a page under kb/ (kb/flows/place-order.md) or an artifact under work/ (work/PEB-42/story.md)');
  if (args.values.completeness && !rel.startsWith('work/')) throw new Error('--completeness is for work artifacts');
  safeJoin(ws, rel);
  if (!fs.existsSync(path.join(ws, rel))) throw new Error(`${rel} does not exist`);
  const r = args.values.completeness ? buildCompletenessPacket(ws, rel) : buildPacket(ws, rel);
  if (r.problems.length) { console.error(`Cannot build a packet for ${rel}:\n  ${r.problems.join('\n  ')}`); process.exit(1); }
  const out = args.values.out ? safeJoin(ws, args.values.out) : packetPath(ws, rel, { completeness: args.values.completeness });
  writeFileEnsured(out, r.text);
  console.log(`Wrote ${path.relative(ws, out)} (${r.ids.length} item${r.ids.length === 1 ? '' : 's'} to judge).`);
}

if (isMain(import.meta.url)) {
  try { main(); } catch (e) { console.error(`error: ${e.message}`); process.exit(1); }
}
