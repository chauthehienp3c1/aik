#!/usr/bin/env node
// Search the workspace corpus index (FTS or plain-text fallback).
import { parseArgs } from 'node:util';
import { resolveWorkspace } from './lib/workspace.mjs';
import { isMain } from './lib/fs-safe.mjs';
import { cliUsage } from './lib/cli-hint.mjs';
import { searchCorpus } from './lib/corpus-index.mjs';

const USAGE = cliUsage(`Usage: node scripts/search.mjs <query> [--workspace <dir>] [--limit N] [--keyword] [--json]

Returns matching chunks with path, source, commit, line range, snippet and score.
Uses hybrid search (meaning + keyword via RRF) when vectors are indexed, else FTS5, else plain-text scan.`);

async function main() {
  let args;
  try {
    args = parseArgs({
      options: { workspace: { type: 'string' }, limit: { type: 'string' }, keyword: { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean' } },
      allowPositionals: true,
      strict: true,
    });
  } catch (e) {
    console.error(`${e.message}\n\n${USAGE}`);
    process.exit(1);
  }
  if (args.values.help) { console.log(USAGE); return; }
  const query = args.positionals.join(' ').trim();
  if (!query) { console.error(`Give a search query.\n\n${USAGE}`); process.exit(1); }
  const ws = resolveWorkspace(args.values.workspace);
  const { hits, mode } = await searchCorpus(ws, query, { limit: args.values.limit, mode: args.values.keyword ? 'fts' : 'auto' });
  if (args.values.json) {
    console.log(JSON.stringify({ mode, query, hits }, null, 2));
    return;
  }
  if (!hits.length) {
    console.log('No matches.');
    return;
  }
  if (mode === 'scan') console.error('note: using plain-text scan (Node 22.5+ needed for FTS index).');
  for (const h of hits) {
    const cite = h.commit ? `[${h.source_id}@${h.commit.slice(0, 7)}]` : `[${h.source_id}]`;
    const sc = typeof h.score === 'number' && Number.isFinite(h.score) ? h.score.toFixed(2) : String(h.score ?? '');
    console.log(`${cite} ${h.path}:${h.start_line}-${h.end_line}  (${sc})`);
    console.log(`  ${h.snippet}`);
  }
}

if (isMain(import.meta.url)) {
  main().catch((e) => { console.error(`error: ${e.message}`); process.exit(1); });
}