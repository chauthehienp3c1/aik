import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmp, copyDemo, write, aik, script } from './helpers.mjs';
import { ensureSqliteFts } from '../engine/scripts/lib/corpus-index.mjs';
import { chunkLines, sanitizeFtsQuery, incrementalIndex, searchCorpus, indexStatus } from '../engine/scripts/lib/corpus-index.mjs';
import { buildIndex } from '../engine/scripts/build-index.mjs';

test('chunkLines respects line ranges and heading breaks', () => {
  const lines = [];
  for (let i = 1; i <= 100; i++) lines.push(i === 41 ? '## Section' : `line ${i}`);
  const text = lines.join('\n');
  const chunks = chunkLines(text, { minLines: 40, maxLines: 80 });
  assert.ok(chunks.length >= 2);
  for (const c of chunks) {
    assert.ok(c.endLine >= c.startLine);
    assert.ok(c.endLine - c.startLine + 1 <= 80);
    assert.match(c.text, /line \d+/);
  }
  const covered = new Set();
  for (const c of chunks) {
    for (let l = c.startLine; l <= c.endLine; l++) covered.add(l);
  }
  assert.equal(covered.size, 100);
  const withHeading = chunks.find((c) => c.text.includes('## Section'));
  assert.ok(withHeading);
});

test('sanitizeFtsQuery quotes tokens and rejects injection', () => {
  assert.equal(sanitizeFtsQuery(''), null);
  assert.equal(sanitizeFtsQuery('foo OR bar'), '"foo" "OR" "bar"');
  assert.equal(sanitizeFtsQuery('"evil"'), '"evil"');
  assert.doesNotMatch(sanitizeFtsQuery('kitchen queue'), / OR /);
});

test('incremental index add, change, delete', async (t) => {
  if (!(await ensureSqliteFts())) {
    t.skip('Node 22.5+ with FTS5 required');
    return;
  }
  const ws = copyDemo();
  try { fs.rmSync(path.join(ws, '.aik', 'index.db')); } catch { /* */ }
  const norm = path.join(ws, 'sources', 'normalized', 'fixture-a.md');
  write(
    norm,
    `---\nsource_id: fixture-a\ntype: markdown\ncommit: abcdef0123456789abcdef0123456789abcdef0\n---\n\nAlpha keyword unique-x7.\n`,
  );
  const kb = path.join(ws, 'kb', 'corpus-fixture.md');
  write(
    kb,
    `---\ntitle: Corpus fixture\n---\n\nBeta keyword unique-y8.\n`,
  );
  delete process.env.AIK_CORPUS_INDEX_FORCE_FALLBACK;
  await incrementalIndex(ws, { full: true });
  let status = await indexStatus(ws);
  assert.equal(status.stale.length, 0);
  const { hits } = await searchCorpus(ws, 'unique-x7', { limit: 5 });
  assert.ok(hits.some((h) => h.path.includes('fixture-a')));
  write(norm, fs.readFileSync(norm, 'utf8').replace('unique-x7', 'unique-x7-changed'));
  await incrementalIndex(ws);
  status = await indexStatus(ws);
  assert.equal(status.stale.length, 0);
  const hits2 = (await searchCorpus(ws, 'unique-x7-changed', { limit: 5 })).hits;
  assert.ok(hits2.length >= 1);
  fs.unlinkSync(norm);
  await incrementalIndex(ws);
  status = await indexStatus(ws);
  assert.ok(!status.stale.includes('sources/normalized/fixture-a.md'));
});

test('search fallback when sqlite forced off', async () => {
  const prev = process.env.AIK_CORPUS_INDEX_FORCE_FALLBACK;
  process.env.AIK_CORPUS_INDEX_FORCE_FALLBACK = '1';
  const ws = copyDemo();
  const norm = path.join(ws, 'sources', 'normalized', 'scan-only.md');
  write(norm, `---\nsource_id: scan-only\ntype: markdown\n---\n\nFallback token zztop-42.\n`);
  const { mode, hits } = await searchCorpus(ws, 'zztop-42', { limit: 5 });
  assert.equal(mode, 'scan');
  assert.ok(hits.some((h) => h.path.endsWith('scan-only.md')));
  if (prev === undefined) delete process.env.AIK_CORPUS_INDEX_FORCE_FALLBACK;
  else process.env.AIK_CORPUS_INDEX_FORCE_FALLBACK = prev;
});

test('aik index regenerates kb/index.md and updates .aik/index.db', async (t) => {
  const ws = copyDemo();
  const indexMd = path.join(ws, 'kb', 'index.md');
  try { fs.rmSync(path.join(ws, '.aik', 'index.db')); } catch { /* */ }
  const r = aik(['index'], { cwd: ws });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  assert.equal(fs.readFileSync(indexMd, 'utf8'), buildIndex(ws));
  assert.match(r.stdout, /kb\/index\.md/);
  if (await ensureSqliteFts()) {
    assert.ok(fs.existsSync(path.join(ws, '.aik', 'index.db')));
    const status = await indexStatus(ws);
    assert.ok(status.chunks > 0);
  } else {
    assert.match(r.stderr + r.stdout, /search index/i);
  }
});

test('ingest and sync honor --no-index and otherwise update index', async () => {
  const base = tmp('corpus-hook-');
  const dir = path.join(base, 'hook-ws');
  const init = aik(['init', 'hook-ws', dir]);
  assert.equal(init.status, 0, init.stderr);
  const nfile = path.join(dir, 'sources', 'exports', 'note.md');
  write(nfile, '# Note\n\nIngest hook phrase hook-phrase-99.\n');
  const ingestNo = script(dir, 'ingest.mjs', ['folder', '--no-index']);
  assert.equal(ingestNo.status, 0);
  assert.ok(!fs.existsSync(path.join(dir, '.aik', 'index.db')));
  const ingestYes = script(dir, 'ingest.mjs', ['folder']);
  assert.equal(ingestYes.status, 0);
  if (await ensureSqliteFts()) {
    assert.ok(fs.existsSync(path.join(dir, '.aik', 'index.db')));
  }
  const syncNo = script(dir, 'sync-sources.mjs', ['--no-index']);
  assert.equal(syncNo.status, 0);
});