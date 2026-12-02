// Local FTS5 + sqlite-vec hybrid RAG search index over sources/normalized/ and kb/ (rebuildable at .aik/index.db).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { walk, sha256, today, isMain } from './fs-safe.mjs';
import { splitFrontmatter } from './frontmatter.mjs';
import { listPages, INDEX_FILE } from './kb.mjs';
import { inventoryIndexText } from './repo-inventory.mjs';
import { ensureLocallyIgnored } from './workspace-lock.mjs';
import {
  attachSqliteVec,
  loadDefaultEmbedder,
  ensureVectorTable,
  dropVectorTable,
  hasVectorTable,
  reciprocalRankFusion,
} from './vector-index.mjs';

export const INDEX_DB_REL = '.aik/index.db';
export const INDEX_UNAVAILABLE_MSG =
  'Corpus search index needs Node 22.5+ with FTS5 (node:sqlite). Upgrade Node, or use aik search anyway for a plain-text fallback.';

const CHUNK_MIN = 40;
const CHUNK_MAX = 80;

/** @type {'pending' | 'ok' | 'fail'} */
let sqliteLoadState = 'pending';
/** @type {import('node:sqlite') | null} */
let sqliteModule = null;

function suppressSqliteExperimentalWarning() {
  const prev = process.listeners('warning');
  const handler = (w) => {
    if (w?.name === 'ExperimentalWarning' && /SQLite|sqlite/i.test(String(w.message))) return;
    for (const fn of prev) fn.call(process, w);
  };
  process.removeAllListeners('warning');
  process.on('warning', handler);
}

/** @returns {boolean} */
export function nodeMeetsSqlite() {
  const m = /^v?(\d+)\.(\d+)/.exec(process.versions.node);
  if (!m) return false;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  return major > 22 || (major === 22 && minor >= 5);
}

async function loadSqlite() {
  if (sqliteLoadState === 'ok') return sqliteModule;
  if (sqliteLoadState === 'fail') return null;
  if (process.env.AIK_CORPUS_INDEX_FORCE_FALLBACK === '1') {
    sqliteLoadState = 'fail';
    sqliteModule = null;
    return null;
  }
  if (!nodeMeetsSqlite()) {
    sqliteLoadState = 'fail';
    sqliteModule = null;
    return null;
  }
  suppressSqliteExperimentalWarning();
  try {
    sqliteModule = await import('node:sqlite');
    const db = new sqliteModule.DatabaseSync(':memory:');
    db.exec('CREATE VIRTUAL TABLE t USING fts5(x)');
    db.close();
    sqliteLoadState = 'ok';
    return sqliteModule;
  } catch {
    sqliteLoadState = 'fail';
    sqliteModule = null;
    return null;
  }
}

export function sqliteFtsAvailable() {
  if (process.env.AIK_CORPUS_INDEX_FORCE_FALLBACK === '1') return false;
  if (sqliteLoadState === 'ok') return true;
  if (sqliteLoadState === 'fail') return false;
  if (!nodeMeetsSqlite()) return false;
  return null; // unknown until loadSqlite()
}

export async function ensureSqliteFts() {
  const mod = await loadSqlite();
  return Boolean(mod);
}

export function indexDbPath(ws) {
  return path.join(ws, INDEX_DB_REL);
}

/** Chunk line-oriented text; line numbers are 1-based inclusive in the original file. */
export function chunkLines(text, { minLines = CHUNK_MIN, maxLines = CHUNK_MAX } = {}) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const chunks = [];
  let start = 0;
  while (start < lines.length) {
    let end = Math.min(start + maxLines, lines.length);
    if (end < lines.length) {
      let best = -1;
      const floor = Math.max(start + 1, start + minLines - 1);
      for (let i = end - 1; i >= floor; i--) {
        const line = lines[i];
        if (line.trim() === '' || /^#{1,6}\s/.test(line)) {
          best = i + 1;
          break;
        }
      }
      if (best > start) end = best;
    }
    const slice = lines.slice(start, end);
    const joined = slice.join('\n');
    if (joined.trim()) {
      chunks.push({ startLine: start + 1, endLine: end, text: joined });
    }
    if (end <= start) break;
    start = end;
  }
  return chunks;
}

function hashFile(abs) {
  return crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
}

function metaFromNormalized(wsRel, text) {
  try {
    const { data, body, bodyStartLine } = splitFrontmatter(text);
    const sourceId = data?.source_id ? String(data.source_id) : path.basename(wsRel, '.md');
    const commit = data?.commit ? String(data.commit) : '';
    return { sourceId, commit, body, bodyStartLine };
  } catch {
    return { sourceId: path.basename(wsRel, '.md'), commit: '', body: text, bodyStartLine: 1 };
  }
}

function metaFromKb(page) {
  const sourceId = page.data?.source_id ? String(page.data.source_id) : page.rel;
  const commit =
    page.data?.verified_at?.commit ? String(page.data.verified_at.commit)
    : page.data?.commit ? String(page.data.commit) : '';
  const body = page.error ? page.text : page.body;
  const bodyStartLine = page.error ? 1 : page.bodyStartLine;
  return { sourceId, commit, body, bodyStartLine };
}

/** @returns {{ path: string, sourceId: string, commit: string, contentHash: string, chunks: { startLine: number, endLine: number, text: string }[] }[]} */
export function collectIndexables(ws) {
  const out = [];
  const normDir = path.join(ws, 'sources', 'normalized');
  if (fs.existsSync(normDir)) {
    for (const rel of walk(normDir)) {
      if (!rel.endsWith('.md')) continue;
      const wsRel = `sources/normalized/${rel}`;
      const abs = path.join(normDir, rel);
      const text = fs.readFileSync(abs, 'utf8');
      const { sourceId, commit, body, bodyStartLine } = metaFromNormalized(wsRel, text);
      const chunks = chunkLines(body).map((c) => ({
        startLine: c.startLine + bodyStartLine - 1,
        endLine: c.endLine + bodyStartLine - 1,
        text: c.text,
      }));
      out.push({ path: wsRel, sourceId, commit, contentHash: hashFile(abs), chunks });
    }
  }
  const invDir = path.join(ws, 'sources', 'inventory');
  if (fs.existsSync(invDir)) {
    for (const rel of walk(invDir)) {
      if (!rel.endsWith('.json')) continue;
      const wsRel = `sources/inventory/${rel}`;
      const abs = path.join(invDir, rel);
      let doc;
      try { doc = JSON.parse(fs.readFileSync(abs, 'utf8')); } catch { continue; }
      const body = inventoryIndexText(doc);
      const chunks = chunkLines(body).map((c) => ({ startLine: c.startLine, endLine: c.endLine, text: c.text }));
      out.push({
        path: wsRel,
        sourceId: doc.repo ?? path.basename(rel, '.json'),
        commit: doc.commit ?? '',
        contentHash: hashFile(abs),
        chunks,
      });
    }
  }
  for (const page of listPages(ws)) {
    if (page.rel === INDEX_FILE) continue;
    const { sourceId, commit, body, bodyStartLine } = metaFromKb(page);
    const abs = path.join(ws, page.rel);
    const chunks = chunkLines(body).map((c) => ({
      startLine: c.startLine + bodyStartLine - 1,
      endLine: c.endLine + bodyStartLine - 1,
      text: c.text,
    }));
    out.push({ path: page.rel, sourceId, commit, contentHash: hashFile(abs), chunks });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

function schemaSql() {
  return `
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS files (
      path TEXT PRIMARY KEY,
      source_id TEXT NOT NULL,
      source_commit TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      indexed_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS chunks (
      id INTEGER PRIMARY KEY,
      path TEXT NOT NULL,
      source_id TEXT NOT NULL,
      source_commit TEXT NOT NULL,
      start_line INTEGER NOT NULL,
      end_line INTEGER NOT NULL,
      text TEXT NOT NULL
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(text, content='chunks', content_rowid='id');
    CREATE TRIGGER IF NOT EXISTS chunks_ai AFTER INSERT ON chunks BEGIN
      INSERT INTO chunks_fts(rowid, text) VALUES (new.id, new.text);
    END;
    CREATE TRIGGER IF NOT EXISTS chunks_ad AFTER DELETE ON chunks BEGIN
      INSERT INTO chunks_fts(chunks_fts, rowid, text) VALUES('delete', old.id, old.text);
    END;
    CREATE TRIGGER IF NOT EXISTS chunks_au AFTER UPDATE ON chunks BEGIN
      INSERT INTO chunks_fts(chunks_fts, rowid, text) VALUES('delete', old.id, old.text);
      INSERT INTO chunks_fts(rowid, text) VALUES (new.id, new.text);
    END;
  `;
}

function openDb(ws, { allowExtension = false } = {}) {
  const mod = sqliteModule;
  if (!mod) throw new Error('sqlite unavailable');
  const file = indexDbPath(ws);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try { ensureLocallyIgnored(ws, INDEX_DB_REL, 'aik corpus index (added by aik)'); } catch { /* lock still works */ }
  let db;
  if (allowExtension) {
    try {
      db = new mod.DatabaseSync(file, { allowExtension: true });
    } catch {
      db = new mod.DatabaseSync(file);
    }
  } else {
    db = new mod.DatabaseSync(file);
  }
  db.exec('PRAGMA foreign_keys = ON;');
  return db;
}

function dropIndexData(db, { vecLoaded = false } = {}) {
  if (vecLoaded) dropVectorTable(db);
  db.exec(`
    DROP TRIGGER IF EXISTS chunks_ai;
    DROP TRIGGER IF EXISTS chunks_ad;
    DROP TRIGGER IF EXISTS chunks_au;
    DROP TABLE IF EXISTS chunks_fts;
    DROP TABLE IF EXISTS chunks;
    DROP TABLE IF EXISTS files;
    DROP TABLE IF EXISTS meta;
  `);
  db.exec(schemaSql());
}

function getMeta(db, key) {
  return db.prepare('SELECT value FROM meta WHERE key = ?').get(key)?.value ?? null;
}

function setMeta(db, key, value) {
  db.prepare('INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

function deletePath(db, filePath, { hasVec = false } = {}) {
  if (hasVec) {
    db.prepare('DELETE FROM chunks_vec WHERE rowid IN (SELECT id FROM chunks WHERE path = ?)').run(filePath);
  }
  db.prepare('DELETE FROM chunks WHERE path = ?').run(filePath);
  db.prepare('DELETE FROM files WHERE path = ?').run(filePath);
}

function indexOneFile(db, rec, indexedAt, { hasVec = false } = {}) {
  deletePath(db, rec.path, { hasVec });
  const insChunk = db.prepare(
    'INSERT INTO chunks(path, source_id, source_commit, start_line, end_line, text) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const insFile = db.prepare(
    'INSERT INTO files(path, source_id, source_commit, content_hash, indexed_at) VALUES (?, ?, ?, ?, ?)',
  );
  const inserted = [];
  for (const c of rec.chunks) {
    const info = insChunk.run(rec.path, rec.sourceId, rec.commit, c.startLine, c.endLine, c.text);
    inserted.push({ id: Number(info.lastInsertRowid), text: c.text });
  }
  insFile.run(rec.path, rec.sourceId, rec.commit, rec.contentHash, indexedAt);
  return inserted;
}

/**
 * @returns {Promise<{ added: number, updated: number, removed: number, totalFiles: number, totalChunks: number, vectors: number, embeddingModel: string | null }>}
 */
export async function incrementalIndex(ws, { full = false, vectors = true, embedder = null, notice = (m) => console.error(m) } = {}) {
  if (!(await ensureSqliteFts())) throw new Error(INDEX_UNAVAILABLE_MSG);
  const files = collectIndexables(ws);
  const db = openDb(ws, { allowExtension: vectors });
  const indexedAt = new Date().toISOString();
  const vecLoaded = vectors ? await attachSqliteVec(db) : false;
  const activeEmbedder = vectors && vecLoaded ? (embedder ?? await loadDefaultEmbedder({ notice })) : null;

  let added = 0;
  let updated = 0;
  let removed = 0;
  const newlyInserted = [];
  let totals;

  try {
    db.exec('BEGIN IMMEDIATE;');
    if (full) dropIndexData(db, { vecLoaded });
    else db.exec(schemaSql());

    const hasVec = vecLoaded && hasVectorTable(db);
    const existing = new Map(
      db.prepare('SELECT path, content_hash FROM files').all().map((r) => [r.path, r.content_hash]),
    );
    const want = new Map(files.map((f) => [f.path, f.contentHash]));

    for (const [p] of existing) {
      if (!want.has(p)) {
        deletePath(db, p, { hasVec });
        removed++;
      }
    }
    for (const rec of files) {
      const prev = existing.get(rec.path);
      if (prev === undefined) {
        newlyInserted.push(...indexOneFile(db, rec, indexedAt, { hasVec }));
        added++;
      } else if (prev !== rec.contentHash) {
        newlyInserted.push(...indexOneFile(db, rec, indexedAt, { hasVec }));
        updated++;
      }
    }
    totals = {
      totalFiles: db.prepare('SELECT COUNT(*) AS n FROM files').get().n,
      totalChunks: db.prepare('SELECT COUNT(*) AS n FROM chunks').get().n,
    };
    setMeta(db, 'last_build', indexedAt);
    setMeta(db, 'engine', 'corpus-index-2');
    db.exec('COMMIT;');
  } catch (e) {
    try { db.exec('ROLLBACK;'); } catch { /* */ }
    db.close();
    throw e;
  }

  let vectorCount = 0;
  const prevModel = getMeta(db, 'embedding_model');
  let embeddingModel = prevModel;
  try {
    if (activeEmbedder) {
      const prevDim = Number(getMeta(db, 'embedding_dim') || 0);
      const needsFullVec =
        full ||
        !hasVectorTable(db) ||
        prevModel !== activeEmbedder.model ||
        prevDim !== activeEmbedder.dimension;

      let toEmbed;
      if (needsFullVec) {
        dropVectorTable(db);
        ensureVectorTable(db, activeEmbedder.dimension);
        toEmbed = db.prepare('SELECT id, text FROM chunks ORDER BY id').all();
      } else {
        toEmbed = newlyInserted;
      }

      if (toEmbed.length) {
        const vecs = await activeEmbedder.embed(toEmbed.map((c) => c.text));
        db.exec('BEGIN IMMEDIATE;');
        try {
          const insVec = db.prepare('INSERT INTO chunks_vec(rowid, embedding) VALUES (?, ?)');
          for (let i = 0; i < toEmbed.length; i++) {
            const v = vecs[i] instanceof Float32Array ? vecs[i] : new Float32Array(vecs[i]);
            insVec.run(BigInt(toEmbed[i].id), v);
          }
          setMeta(db, 'embedding_model', activeEmbedder.model);
          setMeta(db, 'embedding_dim', String(activeEmbedder.dimension));
          db.exec('COMMIT;');
        } catch (e) {
          try { db.exec('ROLLBACK;'); } catch { /* */ }
          throw e;
        }
      } else if (needsFullVec) {
        setMeta(db, 'embedding_model', activeEmbedder.model);
        setMeta(db, 'embedding_dim', String(activeEmbedder.dimension));
      }

      vectorCount = db.prepare('SELECT COUNT(*) AS n FROM chunks_vec').get().n;
      embeddingModel = activeEmbedder.model;
    } else if (vecLoaded && hasVectorTable(db)) {
      vectorCount = db.prepare('SELECT COUNT(*) AS n FROM chunks_vec').get().n;
    }
  } catch (e) {
    notice(`warning: vector index not updated (${e.message}); keyword search still works.`);
    vectorCount = 0;
  } finally {
    db.close();
  }
  return { added, updated, removed, ...totals, vectors: vectorCount, embeddingModel };
}

export async function indexStatus(ws) {
  const file = indexDbPath(ws);
  const onDisk = collectIndexables(ws);
  if (!fs.existsSync(file)) {
    return { exists: false, files: 0, chunks: 0, vectors: 0, embeddingModel: null, lastBuild: null, stale: onDisk.map((f) => f.path) };
  }
  if (!(await ensureSqliteFts())) return { exists: true, unreadable: true };
  const db = openDb(ws, { allowExtension: true });
  try {
    const vecLoaded = await attachSqliteVec(db);
    const files = db.prepare('SELECT COUNT(*) AS n FROM files').get().n;
    const chunks = db.prepare('SELECT COUNT(*) AS n FROM chunks').get().n;
    const vectors = vecLoaded && hasVectorTable(db) ? db.prepare('SELECT COUNT(*) AS n FROM chunks_vec').get().n : 0;
    const embeddingModel = getMeta(db, 'embedding_model');
    const lastBuild = getMeta(db, 'last_build');
    const hashes = new Map(db.prepare('SELECT path, content_hash FROM files').all().map((r) => [r.path, r.content_hash]));
    const stale = [];
    for (const f of onDisk) {
      if (!hashes.has(f.path) || hashes.get(f.path) !== f.contentHash) stale.push(f.path);
    }
    for (const p of hashes.keys()) {
      if (!onDisk.some((f) => f.path === p)) stale.push(p);
    }
    return { exists: true, files, chunks, vectors, embeddingModel, lastBuild, stale: [...new Set(stale)].sort() };
  } finally {
    db.close();
  }
}

/** Build a safe FTS5 MATCH string from user text (token quote, no operators). */
export function sanitizeFtsQuery(raw) {
  const tokens = String(raw ?? '')
    .trim()
    .split(/[^\p{L}\p{N}_-]+/u)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
  if (!tokens.length) return null;
  const quoted = tokens.map((t) => {
    const esc = t.replace(/"/g, '""');
    return `"${esc}"`;
  });
  return quoted.join(' ');
}

function snippet(text, max = 240) {
  const one = text.replace(/\s+/g, ' ').trim();
  if (one.length <= max) return one;
  return `${one.slice(0, max - 1)}…`;
}

function normalizeHits(rows) {
  return rows.map((r) => ({
    path: r.path,
    source_id: r.source_id,
    commit: r.source_commit ?? r.commit ?? '',
    start_line: r.start_line,
    end_line: r.end_line,
    snippet: snippet(r.text),
    score: (() => {
      const v = r.rank_score ?? r.score;
      const n = typeof v === 'number' ? v : Number(v);
      return Number.isFinite(n) ? n : 0;
    })(),
  }));
}

export async function searchCorpus(ws, query, { limit = 10, mode = 'auto', embedder = null } = {}) {
  const lim = Math.max(1, Math.min(50, Number(limit) || 10));
  const fts = sanitizeFtsQuery(query);
  if (!fts) return { mode: 'empty', hits: [] };

  if (process.env.AIK_CORPUS_INDEX_FORCE_FALLBACK === '1') {
    // test hook: scan without opening sqlite
  } else if (await ensureSqliteFts()) {
    const file = indexDbPath(ws);
    if (!fs.existsSync(file)) {
      await incrementalIndex(ws, { full: true, vectors: mode !== 'fts', embedder });
    }
    const db = openDb(ws, { allowExtension: mode !== 'fts' });
    try {
      const candidateLim = Math.max(lim * 2, 20);
      const ftsRows = mode === 'vector'
        ? []
        : db
          .prepare(
            `SELECT c.id, c.path, c.source_id, c.source_commit, c.start_line, c.end_line, c.text,
                    bm25(chunks_fts) AS rank_score
             FROM chunks_fts
             JOIN chunks c ON c.id = chunks_fts.rowid
             WHERE chunks_fts MATCH ?
             ORDER BY rank_score
             LIMIT ?`,
          )
          .all(fts, mode === 'fts' ? lim : candidateLim);

      if (mode !== 'fts' && (await attachSqliteVec(db)) && hasVectorTable(db)) {
        const activeEmbedder = embedder ?? await loadDefaultEmbedder();
        const storedModel = getMeta(db, 'embedding_model');
        const storedDim = Number(getMeta(db, 'embedding_dim') || 0);
        if (
          activeEmbedder &&
          storedModel === activeEmbedder.model &&
          storedDim === activeEmbedder.dimension
        ) {
          const [rawVec] = await activeEmbedder.embed([query]);
          const qVec = rawVec instanceof Float32Array ? rawVec : new Float32Array(rawVec);
          const vecMatches = db
            .prepare('SELECT rowid AS id, distance FROM chunks_vec WHERE embedding MATCH ? AND k = ? ORDER BY distance')
            .all(qVec, candidateLim);
          if (vecMatches.length) {
            const byId = new Map(ftsRows.map((r) => [Number(r.id), r]));
            const missingIds = vecMatches.map((m) => Number(m.id)).filter((id) => !byId.has(id));
            if (missingIds.length) {
              const placeholders = missingIds.map(() => '?').join(',');
              const extra = db
                .prepare(`SELECT id, path, source_id, source_commit, start_line, end_line, text FROM chunks WHERE id IN (${placeholders})`)
                .all(...missingIds);
              for (const r of extra) byId.set(Number(r.id), r);
            }
            if (mode === 'vector') {
              const rows = vecMatches
                .slice(0, lim)
                .map((m) => {
                  const r = byId.get(Number(m.id));
                  return r ? { ...r, rank_score: 1 - Number(m.distance) } : null;
                })
                .filter(Boolean);
              return { mode: 'vector', hits: normalizeHits(rows) };
            }
            const fused = reciprocalRankFusion(
              [ftsRows.map((r) => Number(r.id)), vecMatches.map((m) => Number(m.id))],
              lim,
            );
            const rows = fused
              .map(({ key, score }) => {
                const r = byId.get(key);
                return r ? { ...r, rank_score: score } : null;
              })
              .filter(Boolean);
            return { mode: 'hybrid', hits: normalizeHits(rows) };
          }
        }
      }
      return { mode: 'fts', hits: normalizeHits(ftsRows.slice(0, lim)) };
    } finally {
      db.close();
    }
  }

  const tokens = fts
    .split('"')
    .filter((_, i) => i % 2 === 1)
    .map((t) => t.toLowerCase());
  const files = collectIndexables(ws);
  const scored = [];
  for (const f of files) {
    for (const c of f.chunks) {
      const lower = c.text.toLowerCase();
      let score = 0;
      for (const t of tokens) if (lower.includes(t)) score++;
      if (score > 0) {
        scored.push({
          path: f.path,
          source_id: f.sourceId,
          commit: f.commit,
          start_line: c.startLine,
          end_line: c.endLine,
          text: c.text,
          score: -score,
        });
      }
    }
  }
  scored.sort((a, b) => a.score - b.score || a.path.localeCompare(b.path));
  return { mode: 'scan', hits: normalizeHits(scored.slice(0, lim)) };
}

export async function maybeUpdateCorpusIndex(ws, { noIndex = false, notice = (m) => console.error(m) } = {}) {
  if (noIndex) return { skipped: 'flag' };
  if (!(await ensureSqliteFts())) {
    notice(`note: ${INDEX_UNAVAILABLE_MSG.replace(/\.$/, '')}; skipping corpus index update.`);
    return { skipped: 'no-sqlite' };
  }
  try {
    const r = await incrementalIndex(ws);
    return { ok: r };
  } catch (e) {
    notice(`warning: corpus search index not updated (${e.message})`);
    return { failed: e.message };
  }
}

if (isMain(import.meta.url)) {
  // library only
}