// Filesystem helpers that keep every write inside a chosen root.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const NAME_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;

export function assertName(value, what = 'name') {
  if (typeof value !== 'string' || !NAME_RE.test(value)) {
    throw new Error(
      `Invalid ${what} "${value}". Use 1-63 lowercase letters, digits or hyphens, starting with a letter or digit.`,
    );
  }
  return value;
}

export function isInside(root, target) {
  const rel = path.relative(root, target);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

function realpathOfExistingAncestor(p) {
  let cur = p;
  for (;;) {
    try {
      return fs.realpathSync(cur);
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return cur;
      cur = parent;
    }
  }
}

/**
 * Join relative path parts under root. Throws if the result would leave root,
 * either lexically ("..", absolute parts) or through a symlink.
 */
export function safeJoin(root, ...parts) {
  const absRoot = path.resolve(root);
  for (const p of parts) {
    if (typeof p !== 'string' || p.includes('\0')) throw new Error('Invalid path component');
    if (path.isAbsolute(p)) throw new Error(`Refusing absolute path inside workspace: ${p}`);
  }
  const target = path.resolve(absRoot, ...parts);
  if (!isInside(absRoot, target)) throw new Error(`Path escapes the workspace: ${parts.join('/')}`);
  const realRoot = realpathOfExistingAncestor(absRoot);
  const realTarget = realpathOfExistingAncestor(target);
  if (!isInside(realRoot, realTarget)) throw new Error(`Path escapes the workspace through a symlink: ${parts.join('/')}`);
  return target;
}

/** Relative file paths (posix separators) below dir. Symlinks are skipped, never followed. */
export function walk(dir, { skipDirs = [] } = {}) {
  const out = [];
  function rec(abs, rel) {
    for (const ent of fs.readdirSync(abs, { withFileTypes: true })) {
      if (ent.isSymbolicLink()) continue;
      const r = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        if (skipDirs.includes(ent.name)) continue;
        rec(path.join(abs, ent.name), r);
      } else if (ent.isFile()) out.push(r);
    }
  }
  if (fs.existsSync(dir)) rec(dir, '');
  return out.sort();
}

export function sha256(bufferOrString) {
  return crypto.createHash('sha256').update(bufferOrString).digest('hex');
}

export function sha256File(file) {
  return sha256(fs.readFileSync(file));
}

export function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function dateOf(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function writeFileEnsured(file, content, mode) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, mode ? { mode } : undefined);
}

/** True when the module at metaUrl is the script node was started with (symlink-safe). */
export function isMain(metaUrl) {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(metaUrl));
  } catch {
    return false;
  }
}
