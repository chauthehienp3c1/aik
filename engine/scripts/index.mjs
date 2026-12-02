#!/usr/bin/env node
// Regenerate kb/index.md and update the local FTS corpus index (.aik/index.db).
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { resolveWorkspace } from './lib/workspace.mjs';
import { isMain } from './lib/fs-safe.mjs';
import { INDEX_FILE } from './lib/kb.mjs';
import { buildIndex } from './build-index.mjs';
import { hint, cliUsage } from './lib/cli-hint.mjs';
import { lockOrExit } from './lib/workspace-lock.mjs';
import {
  INDEX_UNAVAILABLE_MSG,
  incrementalIndex,
  indexStatus,
  ensureSqliteFts,
} from './lib/corpus-index.mjs';

const USAGE = cliUsage(`Usage: node scripts/index.mjs [--workspace <dir>] [--check] [--full] [--status] [--no-vectors]

  (default)     regenerate kb/index.md when needed, then update the search index (.aik/index.db)
  --check       exit 1 if kb/index.md is out of date (FTS/vectors are not checked; used by CI)
  --full        drop and rebuild the whole search index (kb/index.md is still regenerated)
  --status      search index counts and stale paths only (read-only; needs Node 22.5+)
  --no-vectors  skip vector embeddings and build keyword (FTS5) index only

The search index needs Node 22.5+ (node:sqlite). When sqlite-vec and the local embedding model are available, vectors are stored in the same .aik/index.db for hybrid RAG search.`);

async function writeKbIndex(ws, { check = false } = {}) {
  const next = buildIndex(ws);
  const file = path.join(ws, INDEX_FILE);
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  if (check) {
    if (current !== next) {
      console.error(`kb/index.md is out of date. Run: ${hint('index')}`);
      return { ok: false, wrote: false };
    }
    console.log('kb/index.md is up to date.');
    return { ok: true, wrote: false };
  }
  if (current === next) {
    console.log('kb/index.md already up to date.');
    return { ok: true, wrote: false };
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, next);
  console.log(`Wrote kb/index.md (${next.split('\n').length - 1} lines).`);
  return { ok: true, wrote: true };
}

async function runFts(ws, { full = false, vectors = true, notice = (m) => console.error(m) }) {
  if (!(await ensureSqliteFts())) {
    notice(`note: ${INDEX_UNAVAILABLE_MSG.replace(/\.$/, '')}; skipping search index update.`);
    return { skipped: true };
  }
  const r = await incrementalIndex(ws, { full, vectors });
  const vecPart = r.vectors ? `, ${r.vectors} vector(s) (${r.embeddingModel ?? 'local'})` : '';
  console.log(
    `Search index: ${r.totalFiles} file(s), ${r.totalChunks} chunk(s) (${r.added} new, ${r.updated} changed, ${r.removed} removed)${vecPart}.`,
  );
  return { ok: r };
}

async function main() {
  let args;
  try {
    args = parseArgs({
      options: {
        workspace: { type: 'string' },
        check: { type: 'boolean' },
        full: { type: 'boolean' },
        status: { type: 'boolean' },
        'no-vectors': { type: 'boolean' },
        help: { type: 'boolean' },
      },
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
      console.error(`note: ${INDEX_UNAVAILABLE_MSG.replace(/\.$/, '')}; no search index to report.`);
      return;
    }
    const s = await indexStatus(ws);
    if (!s.exists) {
      console.log(`No search index yet. Run: ${hint('index')}`);
      return;
    }
    const vecPart = s.vectors ? `, ${s.vectors} vector(s) (${s.embeddingModel ?? 'local'})` : '';
    console.log(`Search index: ${s.files} file(s), ${s.chunks} chunk(s)${vecPart}.`);
    if (s.lastBuild) console.log(`Last build: ${s.lastBuild}`);
    if (s.stale?.length) {
      console.log(`${s.stale.length} stale path(s) (run ${hint('index')}):`);
      for (const p of s.stale.slice(0, 20)) console.log(`  ${p}`);
      if (s.stale.length > 20) console.log(`  … +${s.stale.length - 20} more`);
    } else console.log('Search index matches the workspace.');
    return;
  }

  if (args.values.check) {
    const kb = await writeKbIndex(ws, { check: true });
    process.exit(kb.ok ? 0 : 1);
  }

  const release = lockOrExit(ws, 'index');
  try {
    await writeKbIndex(ws);
    await runFts(ws, { full: args.values.full, vectors: !args.values['no-vectors'] });
  } finally {
    release();
  }
}

if (isMain(import.meta.url)) {
  main().catch((e) => { console.error(`error: ${e.message}`); process.exit(1); });
}