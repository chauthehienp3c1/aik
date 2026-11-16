// ~/.aik/update-state.json — remembers when HTTP release download is blocked so the next run skips the wait.
import fs from 'node:fs';
import path from 'node:path';

export function updateStatePath(home) {
  return path.join(home, 'update-state.json');
}

export function readUpdateState(home) {
  const file = updateStatePath(home);
  if (!fs.existsSync(file)) return {};
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

export function writeDownloadBlocked(home, reason) {
  const file = updateStatePath(home);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(
    file,
    `${JSON.stringify({ downloadBlocked: true, downloadBlockedReason: reason, updated: new Date().toISOString().slice(0, 10) }, null, 2)}\n`,
    { mode: 0o600 },
  );
}