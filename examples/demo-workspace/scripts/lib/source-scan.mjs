// Read-only scan of the normalized sources for secret-shaped strings, with the patterns lint-kb and publish already use.
// It reports where (file:line) and which kind, never the value.
import fs from 'node:fs';
import path from 'node:path';
import { loadManifest } from './workspace.mjs';
import { SECRET_PATTERNS } from './secrets.mjs';

/** @returns {{ checked: string[], hits: { file: string, line: number, what: string }[] }} for the given source ids, or every source when none are given */
export function scanSources(ws, ids = []) {
  const sources = loadManifest(ws).sources;
  const wanted = ids.length ? ids : sources.map((s) => s.id);
  const checked = [];
  const hits = [];
  for (const id of wanted) {
    const src = sources.find((s) => s.id === id);
    if (!src) throw new Error(`No source "${id}" in sources/manifest.yaml`);
    const rel = src.normalized ?? `sources/normalized/${id}.md`;
    const file = path.join(ws, rel);
    if (!fs.existsSync(file)) continue;
    checked.push(rel);
    fs.readFileSync(file, 'utf8').split('\n').forEach((l, i) => {
      for (const [re, what] of SECRET_PATTERNS) if (re.test(l)) hits.push({ file: rel, line: i + 1, what });
    });
  }
  return { checked, hits };
}
