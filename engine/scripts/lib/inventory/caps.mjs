/** Tracks per-kind and total item caps; records what was truncated. */
export function createCapState(limits) {
  return {
    limits,
    total: 0,
    byKind: new Map(),
    truncated: [],
    skipFile: new Set(),
    /** @type {Map<string, { reason: string, kind: string, dropped: number, files: Set<string> }>} */
    dropByKey: new Map(),
  };
}

function dropKey(reason, kind) {
  return `${reason}\0${kind}`;
}

export function noteItemDropped(state, kind, filePath, reason) {
  const k = dropKey(reason, kind);
  let row = state.dropByKey.get(k);
  if (!row) {
    row = { reason, kind, dropped: 0, files: new Set() };
    state.dropByKey.set(k, row);
  }
  row.dropped++;
  if (filePath) row.files.add(String(filePath).replace(/\\/g, '/'));
}

/** Merge drop tallies into `truncated` for JSON export. */
export function finalizeCapTruncation(state) {
  const fromDrops = [];
  for (const row of state.dropByKey.values()) {
    const files = [...row.files].sort();
    const limit = row.reason === 'max_items_per_repo'
      ? state.limits.max_items_per_repo
      : state.limits.max_items_per_kind;
    fromDrops.push({
      what: row.reason === 'max_items_per_kind' ? `kind:${row.kind}` : 'items',
      reason: row.reason,
      kind: row.kind,
      limit,
      dropped: row.dropped,
      files_total: files.length,
      files_sample: files.slice(0, 20),
    });
  }
  const keep = state.truncated.filter((t) => !fromDrops.some((d) => d.what === t.what && d.reason === t.reason));
  state.truncated = [...keep, ...fromDrops];
}

export function canAddItem(state, kind) {
  if (state.total >= state.limits.max_items_per_repo) return false;
  const k = state.byKind.get(kind) ?? 0;
  if (k >= state.limits.max_items_per_kind) return false;
  return true;
}

export function addItem(state, items, item) {
  if (state.total >= state.limits.max_items_per_repo) {
    noteItemDropped(state, item.kind, item.path, 'max_items_per_repo');
    return false;
  }
  const k = state.byKind.get(item.kind) ?? 0;
  if (k >= state.limits.max_items_per_kind) {
    noteItemDropped(state, item.kind, item.path, 'max_items_per_kind');
    return false;
  }
  items.push(item);
  state.total++;
  state.byKind.set(item.kind, k + 1);
  return true;
}

export function noteFileTruncated(state, path, reason, limit) {
  const key = `file:${path}`;
  if (!state.truncated.some((t) => t.what === key)) {
    state.truncated.push({ what: key, reason, limit, path: String(path).replace(/\\/g, '/') });
  }
  state.skipFile.add(path);
}

export function noteFilesNotScanned(state, count, paths = []) {
  if (count <= 0) return;
  const posix = paths.map((p) => String(p).replace(/\\/g, '/'));
  if (!state.truncated.some((t) => t.what === 'files' && t.reason === 'max_items_per_repo')) {
    state.truncated.push({
      what: 'files',
      reason: 'max_items_per_repo',
      limit: state.limits.max_items_per_repo,
      count,
      files_total: posix.length,
      files_sample: posix.slice(0, 20),
    });
  }
}