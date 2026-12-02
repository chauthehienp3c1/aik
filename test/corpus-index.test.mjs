import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmp, copyDemo, write, aik, script } from './helpers.mjs';
import { ensureSqliteFts } from '../engine/scripts/lib/corpus-index.mjs';
import { chunkLines, sanitizeFtsQuery, incrementalIndex, searchCorpus, indexStatus } from '../engine/scripts/lib/corpus-index.mjs';
import { loadSqliteVec, reciprocalRankFusion } from '../engine/scripts/lib/vector-index.mjs';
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

test('reciprocalRankFusion merges rankings and preserves first-list tie order', () => {
  const fused = reciprocalRankFusion([[1, 2], [2, 3]], 3, 60);
  assert.equal(fused[0].key, 2); // appears in both lists
  assert.equal(fused[1].key, 1); // tie with 3, first list wins
  assert.equal(fused[2].key, 3);
});

test('hybrid RAG vector index finds semantic matches and falls back on model mismatch', async (t) => {
  if (!(await ensureSqliteFts()) || !(await loadSqliteVec())) {
    t.skip('Node 22.5+ with FTS5 and sqlite-vec required');
    return;
  }
  // Tiny deterministic 3-dim fake embedder with unique topics so demo pages don't collide
  const makeEmbedder = (model = 'fake/test-v1', dimension = 3) => ({
    model,
    dimension,
    async embed(texts) {
      return texts.map((txt) => {
        const s = txt.toLowerCase();
        if (/zephyr|aurora|breeze/.test(s)) return new Float32Array([1, 0, 0]);
        if (/quartz|marble|granite/.test(s)) return new Float32Array([0, 1, 0]);
        return new Float32Array([0, 0, 1]);
      });
    },
  });

  const ws = copyDemo();
  try { fs.rmSync(path.join(ws, '.aik', 'index.db')); } catch { /* */ }
  const windDoc = path.join(ws, 'sources', 'normalized', 'zephyr-guide.md');
  write(windDoc, '---\nsource_id: zephyr-guide\ntype: markdown\n---\n\nZephyr wind patterns and gentle breeze notes.\n');
  const stoneDoc = path.join(ws, 'sources', 'normalized', 'quartz-guide.md');
  write(stoneDoc, '---\nsource_id: quartz-guide\ntype: markdown\n---\n\nQuartz crystal and granite formations.\n');

  const embedder = makeEmbedder();
  const idx = await incrementalIndex(ws, { full: true, embedder });
  assert.ok(idx.vectors >= 2);
  assert.equal(idx.embeddingModel, 'fake/test-v1');

  const st = await indexStatus(ws);
  assert.equal(st.vectors, idx.vectors);
  assert.equal(st.embeddingModel, 'fake/test-v1');

  // Query uses "aurora" which does NOT appear literally in zephyr-guide.md -> vector match brings it to the top
  const hybrid = await searchCorpus(ws, 'aurora', { limit: 5, embedder });
  assert.equal(hybrid.mode, 'hybrid');
  assert.ok(hybrid.hits.length >= 1);
  assert.ok(hybrid.hits[0].path.endsWith('zephyr-guide.md'));

  // Keyword-only mode skips vectors
  const kwOnly = await searchCorpus(ws, 'quartz', { limit: 5, mode: 'fts', embedder });
  assert.equal(kwOnly.mode, 'fts');
  assert.ok(kwOnly.hits.some((h) => h.path.endsWith('quartz-guide.md')));

  // Different model refuses to compare vectors and falls back to FTS5
  const otherModel = makeEmbedder('fake/other-v2', 3);
  const fallback = await searchCorpus(ws, 'quartz', { limit: 5, embedder: otherModel });
  assert.equal(fallback.mode, 'fts');
  assert.ok(fallback.hits.some((h) => h.path.endsWith('quartz-guide.md')));

  // Vector-phase error keeps committed FTS5 index and returns vectors: 0 with a warning
  const warnings = [];
  const brokenEmbedder = {
    model: 'fake/broken-v1',
    dimension: 3,
    async embed() { throw new Error('boom'); },
  };
  const degraded = await incrementalIndex(ws, { full: true, embedder: brokenEmbedder, notice: (m) => warnings.push(m) });
  assert.ok(degraded.totalChunks > 0);
  assert.equal(degraded.vectors, 0);
  assert.ok(warnings.some((w) => /boom/.test(w)));
});
