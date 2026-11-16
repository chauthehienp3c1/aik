// Git-tracked prior normalized text when content changes (sources/history/<id>/<hash>.md).
import fs from 'node:fs';
import path from 'node:path';
import { safeJoin, writeFileEnsured } from './fs-safe.mjs';
import { createHash } from 'node:crypto';

export function contentKey(text) {
  return createHash('sha256').update(text).digest('hex');
}

/** Append a revision snapshot when normalized body text changes. */
export function archiveRevision(ws, id, contentHash, normalizedRel, bodyText, fetched) {
  const hist = safeJoin(ws, 'sources', 'history', id, `${contentHash}.md`);
  if (!fs.existsSync(hist)) writeFileEnsured(hist, bodyText.replace(/\n*$/, '\n'));
  return { content_hash: contentHash, path: `sources/history/${id}/${contentHash}.md`, fetched };
}

/** Merge revision list; newest content_hash wins for canonical_key. */
export function bumpRevisions(existing, snap) {
  const revs = [...(existing ?? [])];
  if (!revs.some((r) => r.content_hash === snap.content_hash)) revs.push(snap);
  return revs.sort((a, b) => a.fetched.localeCompare(b.fetched));
}