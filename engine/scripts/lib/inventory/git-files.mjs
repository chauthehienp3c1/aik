import fs from 'node:fs';
import path from 'node:path';
import { git } from '../git.mjs';

const SKIP_DIR = new Set([
  'node_modules', 'vendor', 'target', 'build', 'dist', '.gradle', 'out', 'bin', '__pycache__',
  '.next', 'coverage', '.terraform', '.idea', '.vscode',
]);
const BINARY_EXT = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.pdf', '.zip', '.jar', '.war', '.class',
  '.woff', '.woff2', '.ttf', '.eot', '.mp4', '.mp3', '.bin', '.exe', '.dll', '.so', '.dylib',
  '.p12', '.pem', '.der', '.sqlite', '.db',
]);

export function listTrackedFiles(root) {
  let rels;
  try {
    rels = git(['-C', root, 'ls-files']).split('\n').filter(Boolean);
  } catch {
    return [];
  }
  return rels.filter((rel) => {
    const parts = rel.split('/');
    if (parts.includes('.git')) return false;
    if (parts.some((p) => SKIP_DIR.has(p))) return false;
    // Skip hidden directories (e.g. .git was handled); keep dotfiles such as .env.example and .github/**
    for (let i = 0; i < parts.length - 1; i++) {
      if (parts[i].startsWith('.')) return false;
    }
    const ext = path.extname(rel).toLowerCase();
    if (BINARY_EXT.has(ext)) return false;
    return true;
  });
}

export function readTrackedText(root, rel, maxBytes) {
  const abs = path.join(root, rel);
  let st;
  try { st = fs.statSync(abs); } catch { return null; }
  if (!st.isFile() || st.size > maxBytes) return { tooLarge: st.size };
  try {
    const buf = fs.readFileSync(abs);
    if (buf.includes(0)) return null;
    return { text: buf.toString('utf8'), size: st.size };
  } catch {
    return null;
  }
}