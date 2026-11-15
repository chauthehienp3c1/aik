// Refreshing placeholder pages during `atlas upgrade`.
//
// Each release may reword the placeholder pages under kb/ (or replace one with a generated view). Without this,
// every upgrade would leave stale placeholder text behind in workspaces whose teams have not touched those pages.
// The risk is replacing a page a team has written in, so a page is refreshed only when ALL of these hold:
//   1. the template ships a page at that path under kb/, and the page exists in the workspace (nothing is ever created);
//   2. the workspace copy says `status: placeholder` in its frontmatter;
//   3. the workspace copy is byte-for-byte (line endings normalised) a version the engine is known to have shipped:
//      the hash recorded in .atlas/engine.lock.json for that path when it was last written by init or upgrade, or a
//      hash in src/placeholder-history.json (releases before the lock recorded them).
// A page that differs in any way (one added word, a different status, a filled-in page) is left alone, and listed.
// Template pages containing {{tokens}} are skipped: their text differs per team, so a hash cannot say "untouched".
import fs from 'node:fs';
import path from 'node:path';
import { walk, sha256, safeJoin } from '../engine/scripts/lib/fs-safe.mjs';
import { splitFrontmatter } from '../engine/scripts/lib/frontmatter.mjs';

export const textHash = (text) => sha256(String(text).replace(/\r\n?/g, '\n'));

/** kb/ pages the template ships: Map of workspace-relative path -> { abs, text, hash }. */
export function templateKbPages(engineRoot) {
  const dir = path.join(engineRoot, 'workspace-template');
  const out = new Map();
  for (const rel of walk(path.join(dir, 'kb'))) {
    if (!rel.endsWith('.md')) continue;
    const abs = path.join(dir, 'kb', rel);
    const text = fs.readFileSync(abs, 'utf8');
    if (text.includes('{{')) continue;
    out.set(`kb/${rel}`, { abs, text, hash: textHash(text) });
  }
  return out;
}

function history(engineRoot) {
  const file = path.join(engineRoot, 'src', 'placeholder-history.json');
  if (!fs.existsSync(file)) return {};
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

const isPlaceholderText = (text) => {
  try { return splitFrontmatter(text).data?.status === 'placeholder'; } catch { return false; }
};

/** { refresh: [{rel, from, to}], leftAlone: [rel] } for a workspace. Reads only; changes nothing. */
export function planPlaceholderRefresh(ws, engineRoot, lock) {
  const hist = history(engineRoot);
  const refresh = [];
  const leftAlone = [];
  for (const [rel, tpl] of templateKbPages(engineRoot)) {
    const abs = safeJoin(ws, rel);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;
    const text = fs.readFileSync(abs, 'utf8');
    const h = textHash(text);
    if (h === tpl.hash) continue;
    if (!isPlaceholderText(text)) continue; // a page someone filled in (or a generated one): not ours to touch
    const known = new Set([lock?.placeholders?.[rel], ...(hist[rel] ?? [])].filter(Boolean));
    if (known.has(h)) refresh.push({ rel, from: h, to: tpl.hash });
    else leftAlone.push(rel);
  }
  return { refresh, leftAlone };
}

export function applyPlaceholderRefresh(ws, engineRoot, items) {
  const tpl = templateKbPages(engineRoot);
  for (const { rel } of items) {
    const src = tpl.get(rel);
    if (!src) throw new Error(`Engine bug: no template page for ${rel}`);
    fs.writeFileSync(safeJoin(ws, rel), src.text);
  }
}

/** hash of each template kb page as it now stands in the workspace, for pages that match the template exactly. Written to the lock. */
export function recordPlaceholders(ws, engineRoot) {
  const out = {};
  for (const [rel, tpl] of templateKbPages(engineRoot)) {
    const abs = safeJoin(ws, rel);
    if (fs.existsSync(abs) && textHash(fs.readFileSync(abs, 'utf8')) === tpl.hash) out[rel] = tpl.hash;
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}
