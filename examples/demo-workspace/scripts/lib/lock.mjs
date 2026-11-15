// .atlas/engine.lock.json - the record of which files in a workspace are engine-managed.
import fs from 'node:fs';
import path from 'node:path';

export const LOCK_PATH = '.atlas/engine.lock.json';

/**
 * Engine-managed files may only live under these workspace-relative prefixes. `atlas upgrade`
 * refuses to write or delete anything else, even if a (hand-edited) lock file lists it,
 * so a crafted lock can never reach team content such as kb/, sources/ or roles/.
 */
export const MANAGED_PREFIXES = [
  'AGENTS.md',
  'WORKING-AGREEMENT.md',
  '.cursor/skills/atlas-',
  'templates/',
  'scripts/',
  '.atlas/adapters/',
  '.atlas/publishers/',
  '.atlas/schema/',
  '.atlas/docs/',
];

export function isManagedPath(rel) {
  if (rel.includes('..') || rel.startsWith('/') || rel.includes('\0') || rel.includes('\\')) return false;
  return MANAGED_PREFIXES.some((p) => rel === p || rel.startsWith(p));
}

export function readLock(ws) {
  const file = path.join(ws, LOCK_PATH);
  if (!fs.existsSync(file)) return null;
  const lock = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (typeof lock !== 'object' || lock === null || typeof lock.engine_version !== 'string' || typeof lock.files !== 'object' || lock.files === null) {
    throw new Error(`${LOCK_PATH} is malformed`);
  }
  return lock;
}
