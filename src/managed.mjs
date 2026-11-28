// Which files the engine owns inside a workspace, and where they come from.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { walk, sha256File } from '../engine/scripts/lib/fs-safe.mjs';
import { isManagedPath } from '../engine/scripts/lib/lock.mjs';

export const ENGINE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function engineInfo(root = ENGINE_ROOT) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const schema = JSON.parse(fs.readFileSync(path.join(root, 'engine', 'schema', 'version.json'), 'utf8'));
  return { root, version: pkg.version, source: pkg.homepage, schemaVersion: schema.schema_version };
}

// engine/<dir> -> workspace-relative destination
const MAPPING = [
  ['skills', '.aik/skills'],
  ['templates', 'templates'],
  ['scripts', 'scripts'],
  ['adapters', '.aik/adapters'],
  ['publishers', '.aik/publishers'],
  ['schema', '.aik/schema'],
];

// Task guides from the engine's docs/ that every workspace carries (as .aik/docs/<name>), so the
// workspace README can link to them and they match the engine version the workspace is on.
export const SHIPPED_DOCS = ['sources.md', 'refresh.md', 'publishing.md', 'explore.md', 'learn.md', 'status.md', 'workspace.md'];

/** Map of workspace-relative path -> absolute source file in the engine checkout. */
export function managedFileMap(root = ENGINE_ROOT) {
  const map = new Map();
  const engine = path.join(root, 'engine');
  map.set('AGENTS.md', path.join(engine, 'AGENTS.md'));
  map.set('CLAUDE.md', path.join(engine, 'CLAUDE.md'));
  map.set('WORKING-AGREEMENT.md', path.join(engine, 'WORKING-AGREEMENT.md'));
  for (const [src, dest] of MAPPING) {
    for (const rel of walk(path.join(engine, src))) {
      if (src === 'schema' && rel.startsWith('migrations/')) continue; // migrations run from the engine, not the workspace
      // engine/skills/aik-ask/SKILL.md ships as .aik/skills/ask/SKILL.md: Cursor does not scan .aik/, so the global /aik-ask router is the only skill of that name
      const shipped = src === 'skills' ? rel.replace(/^aik-/, '') : rel;
      map.set(`${dest}/${shipped}`, path.join(engine, src, rel));
    }
  }
  for (const name of SHIPPED_DOCS) {
    const file = path.join(root, 'docs', name);
    if (!fs.existsSync(file)) throw new Error(`Engine bug: docs/${name} is listed in SHIPPED_DOCS but missing`);
    map.set(`.aik/docs/${name}`, file);
  }
  for (const rel of map.keys()) {
    if (!isManagedPath(rel)) throw new Error(`Engine bug: ${rel} is outside the managed prefixes in lock.mjs`);
  }
  return map;
}

export function managedHashes(root = ENGINE_ROOT) {
  const out = new Map();
  for (const [rel, abs] of managedFileMap(root)) out.set(rel, sha256File(abs));
  return out;
}

export function compareVersions(a, b) {
  const parse = (v) => {
    const [core, pre] = v.split('-');
    return { n: core.split('.').map(Number), pre: pre ?? null };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] < y.n[i] ? -1 : 1;
  if (x.pre === y.pre) return 0;
  if (x.pre === null) return 1;
  if (y.pre === null) return -1;
  return x.pre < y.pre ? -1 : 1;
}
