// Local vector index (sqlite-vec) and local embeddings (@huggingface/transformers)
// for hybrid RAG search (FTS5 BM25 + dense cosine similarity fused with Reciprocal Rank Fusion).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

export const DEFAULT_EMBEDDING_MODEL = 'Xenova/bge-small-en-v1.5';
export const RRF_K = 60; // Reciprocal Rank Fusion constant (Cormack, Clarke and Buettcher 2009)

/** @type {'pending' | 'ok' | 'fail'} */
let vecLoadState = 'pending';
/** @type {any} */
let vecModule = null;

/** @type {Map<string, any>} */
const embedderCache = new Map();

/**
 * Import an npm package from the aik engine's node_modules (via AIK_ENGINE_ROOT)
 * or fall back to normal module resolution (when running inside the engine repo).
 */
async function importEnginePackage(pkgName) {
  const engineRoot = process.env.AIK_ENGINE_ROOT;
  if (engineRoot) {
    try {
      const req = createRequire(path.join(engineRoot, 'package.json'));
      const resolved = req.resolve(pkgName);
      return await import(pathToFileURL(resolved).href);
    } catch {
      // fall through to normal import
    }
  }
  return await import(pkgName);
}

/** Cache directory for downloaded ONNX embedding models (respects AIK_HOME / HOME). */
export function modelCacheDir() {
  const base = process.env.AIK_HOME || path.join(os.homedir(), '.aik');
  return path.join(base, 'models');
}

/** Load sqlite-vec if available. Returns the module or null. */
export async function loadSqliteVec() {
  if (process.env.AIK_VECTOR_DISABLE === '1') return null;
  if (vecLoadState === 'ok') return vecModule;
  if (vecLoadState === 'fail') return null;
  try {
    const mod = await importEnginePackage('sqlite-vec');
    if (typeof mod?.load !== 'function') {
      vecLoadState = 'fail';
      return null;
    }
    vecModule = mod;
    vecLoadState = 'ok';
    return vecModule;
  } catch {
    vecLoadState = 'fail';
    vecModule = null;
    return null;
  }
}

/** Attach sqlite-vec to an open DatabaseSync instance (opened with allowExtension: true). */
export async function attachSqliteVec(db) {
  const mod = await loadSqliteVec();
  if (!mod) return false;
  try {
    mod.load(db);
    return true;
  } catch {
    return false;
  }
}

/**
 * Load the local ONNX embedding model via @huggingface/transformers.
 * Returns { model, dimension, embed(texts) -> Promise<Float32Array[]> } or null if unavailable.
 * Never downloads models when AIK_TEST=1 or AIK_VECTOR_DISABLE=1.
 */
export async function loadDefaultEmbedder({ model = DEFAULT_EMBEDDING_MODEL, notice = (m) => console.error(m) } = {}) {
  if (process.env.AIK_VECTOR_DISABLE === '1') return null;
  if (process.env.AIK_TEST === '1') return null;
  const cacheDir = modelCacheDir();
  const cacheKey = `${model}@${cacheDir}`;
  if (embedderCache.has(cacheKey)) return embedderCache.get(cacheKey);
  try {
    const transformers = await importEnginePackage('@huggingface/transformers');
    transformers.env.cacheDir = cacheDir;
    const modelDir = path.join(cacheDir, ...model.split('/'));
    if (!fs.existsSync(modelDir)) {
      notice(`note: downloading local embedding model ${model} to ${cacheDir} (one-time)...`);
    }
    const extractor = await transformers.pipeline('feature-extraction', model, {
      dtype: 'q8',
    });
    const runBatch = async (texts) => {
      if (!texts.length) return [];
      const out = [];
      const batchSize = 32;
      for (let i = 0; i < texts.length; i += batchSize) {
        const batch = texts.slice(i, i + batchSize);
        const tensor = await extractor(batch, { pooling: 'mean', normalize: true });
        const dims = tensor.dims;
        const dim = dims[dims.length - 1];
        const data = tensor.data;
        for (let j = 0; j < batch.length; j++) {
          out.push(new Float32Array(data.subarray(j * dim, (j + 1) * dim)));
        }
      }
      return out;
    };
    const [probe] = await runBatch(['']);
    const dimension = probe.length;
    const embedder = {
      model,
      dimension,
      embed: runBatch,
    };
    embedderCache.set(cacheKey, embedder);
    return embedder;
  } catch {
    return null;
  }
}

/** Ensure the chunks_vec virtual table exists for the given dimension. */
export function ensureVectorTable(db, dimension) {
  const dim = Number(dimension);
  if (!Number.isInteger(dim) || dim < 1) throw new Error(`Invalid vector dimension: ${dimension}`);
  db.exec(`CREATE VIRTUAL TABLE IF NOT EXISTS chunks_vec USING vec0(embedding float[${dim}] distance_metric=cosine);`);
}

/** Drop the chunks_vec virtual table if present. */
export function dropVectorTable(db) {
  db.exec('DROP TABLE IF EXISTS chunks_vec;');
}

/** Check whether chunks_vec exists in the database. */
export function hasVectorTable(db) {
  const row = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'chunks_vec'").get();
  return Boolean(row);
}

/**
 * Reciprocal Rank Fusion (Cormack, Clarke and Buettcher 2009).
 * rankings: array of ordered key arrays (best first).
 * Ties keep first-seen order (put FTS5 first so exact keyword matches win ties).
 * @returns {{ key: any, score: number }[]}
 */
export function reciprocalRankFusion(rankings, limit, k = RRF_K) {
  const scores = new Map();
  for (const ranking of rankings) {
    for (let i = 0; i < ranking.length; i++) {
      const key = ranking[i];
      scores.set(key, (scores.get(key) ?? 0) + 1 / (k + i + 1));
    }
  }
  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([key, score]) => ({ key, score }));
}
