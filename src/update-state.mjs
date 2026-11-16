// ~/.aik/update-state.json — install channel, HTTP download skip, and related update metadata.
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

function writeUpdateState(home, patch) {
  const file = updateStatePath(home);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const next = { ...readUpdateState(home), ...patch, updated: new Date().toISOString().slice(0, 10) };
  fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  return next;
}

export function writeDownloadBlocked(home, reason) {
  writeUpdateState(home, { downloadBlocked: true, downloadBlockedReason: reason });
}

/** Record how this machine tracks aik (main branch vs release tags). */
export function writeInstallChannel(home, { channel, sourceDir, engineCommit, releaseTag } = {}) {
  const patch = {};
  if (channel) patch.channel = channel;
  if (sourceDir) patch.sourceDir = sourceDir;
  if (engineCommit) patch.engineCommit = engineCommit;
  if (releaseTag) patch.releaseTag = releaseTag;
  return writeUpdateState(home, patch);
}