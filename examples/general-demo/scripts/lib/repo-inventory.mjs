// Deterministic per-repo structural inventory at sources/inventory/<id>.json
import fs from 'node:fs';
import path from 'node:path';
import { git } from './git.mjs';
import { sha256, safeJoin, writeFileEnsured, today } from './fs-safe.mjs';
import { loadManifest, saveManifest, loadLocal, loadConfig } from './workspace.mjs';
import { resolveInventoryConfig, INVENTORY_EXTRACTOR_VERSION } from './inventory/defaults.mjs';
import { createCapState, noteFilesNotScanned, finalizeCapTruncation } from './inventory/caps.mjs';
import { listTrackedFiles, readTrackedText } from './inventory/git-files.mjs';
import { dispatchExtract, extractAuthors, noteFileTruncated } from './inventory/extractors.mjs';
import { frameworkExtractorsFor } from './inventory/registry.mjs';
import { springFactsToInventory } from './inventory/spring-bridge.mjs';
import { itemKey } from './inventory/items.mjs';

export const INVENTORY_SCHEMA = 'aik-inventory-1';

export function inventoryRel(id) {
  return `sources/inventory/${id}.json`;
}

export function buildRepoInventory({ repoId, commit, root, config }) {
  const limits = resolveInventoryConfig(config);
  const state = createCapState(limits);
  const items = [];
  const notes = [];
  if (!root) {
    return {
      schema: INVENTORY_SCHEMA,
      repo: repoId,
      commit: commit ?? '',
      generated_at: today(),
      items: [],
      notes: ['no inventory: no clone'],
    };
  }
  const files = listTrackedFiles(root);
  for (let fi = 0; fi < files.length; fi++) {
    const rel = files[fi];
    if (state.total >= limits.max_items_per_repo) {
      noteFilesNotScanned(state, files.length - fi, files.slice(fi));
      break;
    }
    const read = readTrackedText(root, rel, limits.max_file_bytes);
    if (read?.tooLarge) {
      noteFileTruncated(state, rel, 'max_file_bytes', limits.max_file_bytes);
      continue;
    }
    if (!read?.text) continue;
    dispatchExtract(rel, read.text, repoId, commit, state, items, root, limits);
  }
  extractAuthors(root, repoId, commit, state, items, limits);
  for (const fx of frameworkExtractorsFor(root, files)) {
    try {
      const facts = fx.extract(repoId, commit, root);
      if (fx.id === 'spring') springFactsToInventory(facts, state, items);
      notes.push(`framework:${fx.id}`);
    } catch (e) {
      notes.push(`framework:${fx.id} failed (${String(e.message).split('\n')[0].slice(0, 120)})`);
    }
  }
  const seen = new Set();
  const deduped = [];
  for (const it of items) {
    const k = itemKey(it);
    if (seen.has(k)) continue;
    seen.add(k);
    deduped.push(it);
  }
  finalizeCapTruncation(state);
  return {
    schema: INVENTORY_SCHEMA,
    repo: repoId,
    commit,
    extractor_version: INVENTORY_EXTRACTOR_VERSION,
    generated_at: today(),
    items: deduped,
    ...(state.truncated.length ? { truncated: state.truncated } : {}),
    ...(notes.length ? { notes } : {}),
  };
}

export function inventoryHash(doc) {
  return sha256(JSON.stringify({
    schema: doc.schema,
    repo: doc.repo,
    commit: doc.commit,
    extractor_version: doc.extractor_version ?? 0,
    items: doc.items,
    truncated: doc.truncated ?? [],
  }));
}

export function inventoryNeedsRefresh(ws, entry, { hasClone = true } = {}) {
  if (!entry || entry.type !== 'repo' || !hasClone) return false;
  const rel = entry.inventory ?? inventoryRel(entry.id);
  const file = path.join(ws, rel);
  if (!fs.existsSync(file)) return true;
  let onDisk;
  try { onDisk = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return true; }
  if ((onDisk.extractor_version ?? 0) !== INVENTORY_EXTRACTOR_VERSION) return true;
  if (onDisk.commit !== entry.commit) return true;
  const h = inventoryHash(onDisk);
  if (!entry.inventory_hash) return true;
  return h !== entry.inventory_hash;
}

export function writeInventoryFile(ws, id, doc) {
  const rel = inventoryRel(id);
  const out = safeJoin(ws, ...rel.split('/'));
  const hash = inventoryHash(doc);
  let prev = null;
  if (fs.existsSync(out)) {
    try { prev = JSON.parse(fs.readFileSync(out, 'utf8')); } catch { /* unreadable — rewrite */ }
  }
  if (prev && inventoryHash(prev) === hash) {
    return { rel, hash, skippedWrite: true };
  }
  writeFileEnsured(out, `${JSON.stringify(doc, null, 2)}\n`);
  return { rel, hash, skippedWrite: false };
}

/**
 * Refresh inventory for one repo source. Never throws — returns { ok, message, notes } for reporting.
 */
export function refreshRepoInventory(ws, id, { root, commit, referenceOnly = false } = {}) {
  const cfg = loadConfig(ws, { check: false });
  const manifest = loadManifest(ws);
  const entry = manifest.sources.find((s) => s.id === id);
  if (!entry || entry.type !== 'repo') return { ok: false, message: `not a repo source` };
  let resolvedRoot = root;
  let resolvedCommit = commit ?? entry.commit;
  if (!referenceOnly && !resolvedRoot) {
    const local = loadLocal(ws);
    const clone = local.repo_paths[id];
    if (clone && fs.existsSync(clone)) {
      resolvedRoot = clone;
      try { resolvedCommit = git(['-C', clone, 'rev-parse', 'HEAD']).trim(); } catch { /* keep manifest */ }
    }
  }
  try {
    const doc = buildRepoInventory({
      repoId: id,
      commit: resolvedCommit ?? '',
      root: referenceOnly ? null : resolvedRoot,
      config: cfg,
    });
    if (!resolvedRoot && !referenceOnly) doc.notes = [...(doc.notes ?? []), 'no inventory: no clone'];
    const { rel, hash, skippedWrite } = writeInventoryFile(ws, id, doc);
    entry.inventory = rel;
    entry.inventory_hash = hash;
    if (!resolvedRoot) entry.inventory_note = 'no clone on this machine';
    else delete entry.inventory_note;
    manifest.sources = manifest.sources.map((s) => (s.id === id ? entry : s));
    saveManifest(ws, manifest);
    return { ok: true, path: rel, itemCount: doc.items.length, notes: doc.notes ?? [], truncated: doc.truncated ?? [], skippedWrite };
  } catch (e) {
    return { ok: false, message: e.message.split('\n')[0].slice(0, 200) };
  }
}

export function refreshAllRepoInventories(ws) {
  const manifest = loadManifest(ws);
  const local = loadLocal(ws);
  return manifest.sources
    .filter((s) => s.type === 'repo')
    .map((s) => {
      const clone = local.repo_paths[s.id];
      const hasClone = clone && fs.existsSync(clone);
      return { id: s.id, ...refreshRepoInventory(ws, s.id, { root: hasClone ? clone : null, commit: s.commit, referenceOnly: !hasClone }) };
    });
}

/** One-line counts per kind for status / coverage helpers. */
export function summarizeInventoryDoc(doc) {
  const byKind = {};
  for (const it of doc.items ?? []) byKind[it.kind] = (byKind[it.kind] ?? 0) + 1;
  return { total: (doc.items ?? []).length, byKind };
}

/** Repos whose inventory JSON has a non-empty `truncated` list. */
export function inventoryTruncationWarnings(ws) {
  const manifest = loadManifest(ws);
  const out = [];
  for (const s of manifest.sources) {
    if (s.type !== 'repo') continue;
    const doc = loadInventory(ws, s.id);
    if (!doc?.truncated?.length) continue;
    out.push({ repo: s.id, entries: doc.truncated });
  }
  return out;
}

export function formatInventoryTruncationWarnings(warnings) {
  if (!warnings?.length) return [];
  const lines = ['WARNING: structural inventory is incomplete (caps hit):'];
  for (const { repo, entries } of warnings) {
    for (const e of entries) {
      const dropped = e.dropped ?? e.count ?? '?';
      const kind = e.kind ?? e.what?.replace(/^kind:/, '') ?? e.what;
      lines.push(`  ${repo}: ${e.reason} kind=${kind} limit=${e.limit} dropped=${dropped}${e.files_total != null ? ` files=${e.files_total}` : ''}`);
      if (e.files_sample?.length) lines.push(`    e.g. ${e.files_sample.slice(0, 5).join(', ')}${e.files_total > 5 ? ', …' : ''}`);
    }
  }
  return lines;
}

export function loadInventory(ws, id) {
  const manifest = loadManifest(ws);
  const entry = manifest.sources.find((s) => s.id === id);
  const rel = entry?.inventory ?? inventoryRel(id);
  const file = path.join(ws, rel);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Plain-text lines for FTS indexing (cheap search surface). */
export function inventoryIndexText(doc) {
  const lines = [`inventory ${doc.repo} @ ${doc.commit}`];
  for (const it of doc.items ?? []) {
    lines.push(`${it.kind} ${it.name} ${it.path}:${it.start}-${it.end}`);
  }
  return lines.join('\n');
}