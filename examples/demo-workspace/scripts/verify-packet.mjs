#!/usr/bin/env node
// Build the verification packet for one page: the statements, the cited source text for each, and the
// diagram boxes and arrows with the statements that should back them. Handed to a second agent
// (the atlas-verify skill) that has seen none of the writer's reasoning.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { isMain, safeJoin, writeFileEnsured } from './lib/fs-safe.mjs';
import { resolveWorkspace } from './lib/workspace.mjs';
import { buildPacket } from './lib/packet.mjs';

const USAGE = `Usage: node scripts/verify-packet.mjs <kb/page.md> [--workspace <dir>] [--out <file>]

Writes .atlas/verify/<page>.packet.md (git-ignored) and prints its path. Fails, listing why, if the page has
uncited statements, malformed or unresolved citations (including code citations with no local clone registered
in .atlas/local.yaml): a packet is only useful if the cited text can be shown.`;

export function packetPath(ws, pageRel) {
  return safeJoin(ws, '.atlas', 'verify', `${pageRel.replace(/^kb\//, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/-md$/, '')}.packet.md`);
}

function main() {
  let args;
  try { args = parseArgs({ options: { workspace: { type: 'string' }, out: { type: 'string' }, help: { type: 'boolean' } }, allowPositionals: true, strict: true }); } catch (e) { console.error(`${e.message}\n\n${USAGE}`); process.exit(1); }
  if (args.values.help || args.positionals.length !== 1) { console.log(USAGE); process.exit(args.values.help ? 0 : 1); }
  const ws = resolveWorkspace(args.values.workspace);
  const rel = path.relative(ws, path.resolve(ws, args.positionals[0])).split(path.sep).join('/');
  if (!/^kb\/.+\.md$/.test(rel)) throw new Error('give a page under kb/, for example kb/flows/place-order.md');
  safeJoin(ws, rel);
  if (!fs.existsSync(path.join(ws, rel))) throw new Error(`${rel} does not exist`);
  const r = buildPacket(ws, rel);
  if (r.problems.length) { console.error(`Cannot build a packet for ${rel}:\n  ${r.problems.join('\n  ')}`); process.exit(1); }
  const out = args.values.out ? safeJoin(ws, args.values.out) : packetPath(ws, rel);
  writeFileEnsured(out, r.text);
  console.log(`Wrote ${path.relative(ws, out)} (${r.ids.length} items to judge).`);
}

if (isMain(import.meta.url)) {
  try { main(); } catch (e) { console.error(`error: ${e.message}`); process.exit(1); }
}
