#!/usr/bin/env node
// Incremental FTS index of sources/normalized/ and kb/ at .aik/index.db
import { parseArgs } from 'node:util';
import { resolveWorkspace } from './lib/workspace.mjs';
import { isMain } from './lib/fs-safe.mjs';
import { hint, cliUsage } from './lib/cli-hint.mjs';
import { lockOrExit } from './lib/workspace-lock.mjs';
import {
  INDEX_UNAVAILABLE_MSG,
  incrementalIndex,
  indexStatus,
  ensureSqliteFts,
} from './lib/corpus-index.mjs';

const USAGE = cliUsage(`Usage: node scripts/corpus-index.mjs [--workspace <dir>] [--full] [--status]

Builds or updates the local search index (.aik/index.db) over sources/normalized/ and kb/.
  (default)   index only new or changed files
  --full      drop and rebuild the whole index
  --status    counts, last build time, and paths that differ from the index

Needs Node 22.5+ (node:sqlite with FTS5). Keyword search only; semantic search is future opt-in.
One writer at a time: takes the same write lock as ingest and sync.`);

async function main() {
  let args;
  try {
    args = parseArgs({
      options: { workspace: { type: 'string' }, full: { type: 'boolean' }, status: { type: 'boolean' }, help: { type: 'boolean' } },
      strict: true,
    });
  } catch (e) {
    console.error(`${e.message}\n\n${USAGE}`);
    process.exit(1);
  }
  if (args.values.help) { console.log(USAGE); return; }
  const ws = resolveWorkspace(args.values.workspace);

  if (args.values.status) {
    if (!(await ensureSqliteFts())) {
      console.error(INDEX_UNAVAILABLE_MSG);
      process.exit(1);
    }
    const s = await indexStatus(ws);
    if (!s.exists) {
      console.log('No index yet. Run: ' + hint('index'));
      return;
    }
    console.log(`Index: ${s.files} file(s), ${s.chunks} chunk(s).`);
    if (s.lastBuild) console.log(`Last build: ${s.lastBuild}`);
    if (s.stale?.length) {
      console.log(`${s.stale.length} stale path(s) (run ${hint('index')}):`);
      for (const p of s.stale.slice(0, 20)) console.log(`  ${p}`);
      if (s.stale.length > 20) console.log(`  … +${s.stale.length - 20} more`);
    } else console.log('Index matches the workspace.');
    return;
  }

  if (!(await ensureSqliteFts())) {
    console.error(INDEX_UNAVAILABLE_MSG);
    process.exit(1);
  }
  const release = lockOrExit(ws, 'corpus-index');
  try {
    const r = await incrementalIndex(ws, { full: args.values.full });
    console.log(
      `Index updated: ${r.totalFiles} file(s), ${r.totalChunks} chunk(s) (${r.added} new, ${r.updated} changed, ${r.removed} removed).`,
    );
  } finally {
    release();
  }
}

if (isMain(import.meta.url)) {
  main().catch((e) => { console.error(`error: ${e.message}`); process.exit(1); });
}