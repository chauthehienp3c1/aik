// Read-only scan of the normalized sources for secret-shaped strings (the patterns lint-kb and publish already use) and for personal
// data (e-mail addresses and phone numbers, in personal-data.mjs, which lint-kb does not use). It reports where (file:line) and which
// kind, never the value.
import fs from 'node:fs';
import path from 'node:path';
import { loadManifest } from './workspace.mjs';
import { SECRET_PATTERNS } from './secrets.mjs';
import { personalDataKinds } from './personal-data.mjs';

/** @returns {{ checked: string[], hits: { file: string, line: number, what: string, personal: boolean }[] }} for the given source ids, or every source when none are given */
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
      for (const [re, what] of SECRET_PATTERNS) if (re.test(l)) hits.push({ file: rel, line: i + 1, what, personal: false });
      for (const what of personalDataKinds(l)) hits.push({ file: rel, line: i + 1, what, personal: true });
    });
  }
  return { checked, hits };
}
