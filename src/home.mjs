// The per-machine side of atlas: where the engine is installed ($ATLAS_HOME, default ~/.atlas), the small record of
// workspaces created or added on this machine, and the one global Cursor skill (/atlas).
// Nothing here is read by a workspace, and nothing in a workspace reads it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../engine/scripts/lib/workspace.mjs';
import { readLock } from '../engine/scripts/lib/lock.mjs';
import { ENGINE_ROOT } from './managed.mjs';

export const SKILL_MARKER = 'atlas-global-skill';
export const MAX_WORKSPACES = 200;

export function atlasHome(env = process.env) {
  if (env.ATLAS_HOME) {
    if (!path.isAbsolute(env.ATLAS_HOME)) throw new Error('ATLAS_HOME must be an absolute path');
    return path.resolve(env.ATLAS_HOME);
  }
  return path.join(os.homedir(), '.atlas');
}

export const globalSkillsDir = () => path.join(os.homedir(), '.cursor', 'skills');

// ---- the workspace record: ~/.atlas/workspaces.json -------------------------------------------------------------
// One entry per workspace: { name, team, path, added }. Nothing else is recorded (no contents, no remotes, no tokens).

const registryFile = (home) => path.join(home, 'workspaces.json');

export function readRegistry(home = atlasHome()) {
  const file = registryFile(home);
  if (!fs.existsSync(file)) return [];
  let data;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { throw new Error(`${file} is not valid JSON; fix or delete it (it only lists workspace folders)`); }
  const list = Array.isArray(data?.workspaces) ? data.workspaces : [];
  return list.filter((w) => w && typeof w.path === 'string' && typeof w.name === 'string');
}

export function registerWorkspace(ws, home = atlasHome()) {
  const abs = fs.realpathSync(path.resolve(ws));
  const cfg = loadConfig(abs, { check: false });
  const entry = { name: String(cfg.workspace ?? path.basename(abs)), team: String(cfg.team ?? ''), path: abs, added: new Date().toISOString().slice(0, 10) };
  const list = readRegistry(home).filter((w) => w.path !== abs);
  list.push(entry);
  while (list.length > MAX_WORKSPACES) list.shift();
  fs.mkdirSync(home, { recursive: true });
  const tmp = `${registryFile(home)}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ workspaces: list }, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, registryFile(home));
  return entry;
}

/** What `atlas list` shows: each recorded workspace with the engine version it is pinned to, or that it is gone. */
export function describeWorkspaces(home = atlasHome()) {
  return readRegistry(home).map((w) => {
    let state = 'missing';
    let pinned = null;
    try {
      if (fs.existsSync(path.join(w.path, 'atlas.config.yaml'))) {
        pinned = readLock(w.path)?.engine_version ?? null;
        state = pinned ? 'ok' : 'no-lock';
      }
    } catch { state = 'unreadable'; }
    return { ...w, state, pinned };
  });
}

// ---- the global /atlas skill ---------------------------------------------------------------------------------------

export function globalSkillSource(engineRoot = ENGINE_ROOT) {
  return path.join(engineRoot, 'global', 'skills', 'atlas', 'SKILL.md');
}

/** The skill is ours only if its folder holds just SKILL.md and that file carries the marker. */
export function globalSkillState(dir = path.join(globalSkillsDir(), 'atlas')) {
  if (!fs.existsSync(dir)) return 'absent';
  const entries = fs.readdirSync(dir);
  const file = path.join(dir, 'SKILL.md');
  if (entries.length === 1 && entries[0] === 'SKILL.md' && fs.statSync(file).isFile() && fs.readFileSync(file, 'utf8').includes(SKILL_MARKER)) return 'ours';
  if (entries.length === 0) return 'absent';
  return 'foreign';
}

/** Copies the skill in. Returns 'installed' | 'updated' | 'unchanged' | 'foreign' (nothing written). */
export function installGlobalSkill(engineRoot = ENGINE_ROOT, dir = path.join(globalSkillsDir(), 'atlas')) {
  const state = globalSkillState(dir);
  if (state === 'foreign') return 'foreign';
  const text = fs.readFileSync(globalSkillSource(engineRoot), 'utf8');
  if (!text.includes(SKILL_MARKER)) throw new Error('Engine bug: the global skill lacks its marker');
  const dest = path.join(dir, 'SKILL.md');
  if (state === 'ours' && fs.readFileSync(dest, 'utf8') === text) return 'unchanged';
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${dest}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, dest);
  return state === 'ours' ? 'updated' : 'installed';
}
