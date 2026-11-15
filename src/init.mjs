// atlas init: create a workspace from workspace-template/ plus the engine-managed files.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { assertName, safeJoin, walk, sha256, today, writeFileEnsured } from '../engine/scripts/lib/fs-safe.mjs';
import { LOCK_PATH } from '../engine/scripts/lib/lock.mjs';
import { runDoctor } from '../engine/scripts/doctor.mjs';
import { ENGINE_ROOT, engineInfo, managedFileMap, managedHashes } from './managed.mjs';
import { recordPlaceholders } from './placeholders.mjs';
import { recordRendered } from './readme.mjs';

function defaultTeam(name) {
  const base = name.replace(/-atlas$/, '');
  return base.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

function assertTeam(team) {
  if (typeof team !== 'string' || team.trim() === '' || team.length > 80 || /[\u0000-\u001f\u007f]/.test(team)) {
    throw new Error('--team must be 1-80 characters with no control characters or line breaks');
  }
  return team.trim();
}

export function renderTemplate(text, vars) {
  return text.replace(/\{\{([a-z_]+)\}\}/g, (m, k) => (k in vars ? vars[k] : m));
}

export function initWorkspace(name, targetArg, { team, git = true, engineRoot = ENGINE_ROOT } = {}) {
  assertName(name, 'workspace name');
  const info = engineInfo(engineRoot);
  const teamName = assertTeam(team ?? defaultTeam(name));
  const target = path.resolve(targetArg ?? name);
  if (fs.existsSync(target)) {
    if (!fs.statSync(target).isDirectory()) throw new Error(`${target} exists and is not a directory`);
    if (fs.readdirSync(target).length > 0) throw new Error(`${target} is not empty. Init only creates new workspaces; use \`atlas upgrade\` for an existing one.`);
  }
  fs.mkdirSync(target, { recursive: true });

  const vars = {
    name,
    team: teamName,
    team_json: JSON.stringify(teamName),
    engine_version: info.version,
    engine_source: info.source,
    schema_version: String(info.schemaVersion),
    date: today(),
  };

  const templateDir = path.join(engineRoot, 'workspace-template');
  for (const rel of walk(templateDir)) {
    const dest = safeJoin(target, rel);
    const raw = fs.readFileSync(path.join(templateDir, rel));
    const isText = !raw.includes(0);
    writeFileEnsured(dest, isText ? renderTemplate(raw.toString('utf8'), vars) : raw);
  }

  const files = {};
  const hashes = managedHashes(engineRoot);
  for (const [rel, abs] of managedFileMap(engineRoot)) {
    const dest = safeJoin(target, rel);
    if (fs.existsSync(dest)) throw new Error(`Template collides with engine-managed file ${rel}; this is an engine bug`);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(abs, dest);
    files[rel] = hashes.get(rel);
  }
  const lock = { engine_version: info.version, schema_version: info.schemaVersion, files: Object.fromEntries(Object.entries(files).sort()), placeholders: recordPlaceholders(target, engineRoot), rendered: recordRendered(target, engineRoot, { workspace: name, team: teamName }) };
  writeFileEnsured(safeJoin(target, LOCK_PATH), JSON.stringify(lock, null, 2) + '\n');

  if (git && !fs.existsSync(path.join(target, '.git'))) {
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: target, stdio: 'ignore' });
  }
  execFileSync(process.execPath, [path.join(target, 'scripts', 'build-index.mjs'), '--workspace', target], { stdio: 'pipe' });

  const doctor = runDoctor(target);
  return { target, version: info.version, files: Object.keys(files).length, doctor, sha: sha256(JSON.stringify(lock)) };
}
