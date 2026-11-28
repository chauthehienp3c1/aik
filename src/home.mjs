// The per-machine side of aik: where the engine is installed ($AIK_HOME, default ~/.aik), the small record of
// workspaces created or added on this machine, the one global Cursor skill (/aik), and where the global rule files go (Cursor, Claude Code, Codex, Antigravity).
// Nothing here is read by a workspace, and nothing in a workspace reads it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../engine/scripts/lib/workspace.mjs';
import { readLock } from '../engine/scripts/lib/lock.mjs';
import { ENGINE_ROOT } from './managed.mjs';

export const SKILL_MARKER = 'aik-global-skill';
export const RULE_MARKER = 'aik-global-rule';
export const RULE_NAME = 'aik-professional-work';
export const MAX_WORKSPACES = 200;

/** True when `engineRoot` is the engine inside the aik home (`<home>/engine`), the only one `aik update` and the global files are managed from. */
export function isInstalledEngine(engineRoot = ENGINE_ROOT, home = aikHome()) {
  const root = fs.realpathSync(engineRoot);
  const installed = path.join(fs.existsSync(home) ? fs.realpathSync(home) : home, 'engine');
  return { ok: root === installed, root, installed };
}

export function aikHome(env = process.env) {
  if (env.AIK_HOME) {
    if (!path.isAbsolute(env.AIK_HOME)) throw new Error('AIK_HOME must be an absolute path');
    return path.resolve(env.AIK_HOME);
  }
  return path.join(os.homedir(), '.aik');
}

export const globalSkillsDir = () => path.join(os.homedir(), '.cursor', 'skills');
export const claudeSkillsDir = () => path.join(os.homedir(), '.claude', 'skills');
/** OpenAI Codex's user-level skills folder (~/.agents/skills, https://learn.chatgpt.com/docs/build-skills.md). */
export const codexSkillsDir = () => path.join(os.homedir(), '.agents', 'skills');
/** Google Antigravity's global skills folder (~/.gemini/config/skills, https://antigravity.google/docs/skills/). */
export const geminiSkillsDir = () => path.join(os.homedir(), '.gemini', 'config', 'skills');
/** Cursor's user-level rules folder, and Claude Code's (documented at https://code.claude.com/docs/en/memory, section User-level rules). */
export const globalRulesDir = () => path.join(os.homedir(), '.cursor', 'rules');
export const claudeRulesDir = () => path.join(os.homedir(), '.claude', 'rules');
/**
 * OpenAI Codex's home: $CODEX_HOME, else ~/.codex. Its global instructions are AGENTS.override.md (when not empty) or else AGENTS.md in
 * that folder (https://learn.chatgpt.com/docs/agent-configuration/agents-md). Returns null when CODEX_HOME is set but not absolute,
 * so aik never writes relative to whatever folder it happens to run in.
 */
export const codexHome = (env = process.env) => {
  if (!env.CODEX_HOME) return path.join(os.homedir(), '.codex');
  return path.isAbsolute(env.CODEX_HOME) ? path.resolve(env.CODEX_HOME) : null;
};
/**
 * Google Antigravity's global modular rules folder, ~/.gemini/config/rules (https://antigravity.google/docs/rules/); scanned one level deep.
 * ~/.gemini is also Gemini CLI's folder, which does not read config/rules, so on a machine with only Gemini CLI the file sits unused.
 */
export const geminiRulesDir = () => path.join(os.homedir(), '.gemini', 'config', 'rules');

// ---- the workspace record: ~/.aik/workspaces.json -------------------------------------------------------------
// One entry per workspace: { name, team, path, added }. Nothing else is recorded (no contents, no remotes, no tokens).

const registryFile = (home) => path.join(home, 'workspaces.json');

export function readRegistry(home = aikHome()) {
  const file = registryFile(home);
  if (!fs.existsSync(file)) return [];
  let data;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { throw new Error(`${file} is not valid JSON; fix or delete it (it only lists workspace folders)`); }
  const list = Array.isArray(data?.workspaces) ? data.workspaces : [];
  return list.filter((w) => w && typeof w.path === 'string' && typeof w.name === 'string');
}

/** Drop one workspace from the machine record by name (exact) or path. Returns the removed entry. */
export function removeWorkspace(nameOrPath, home = aikHome()) {
  const needle = String(nameOrPath ?? '').trim();
  if (!needle) throw new Error('give the workspace name (aik list shows names) or its folder path');
  const list = readRegistry(home);
  const abs = path.isAbsolute(needle) ? fs.realpathSync(path.resolve(needle)) : null;
  const i = list.findIndex((w) => w.name === needle || (abs && w.path === abs));
  if (i < 0) throw new Error(`no recorded workspace matches "${needle}" (aik list shows names)`);
  const [removed] = list.splice(i, 1);
  fs.mkdirSync(home, { recursive: true });
  const file = registryFile(home);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ workspaces: list }, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file);
  return removed;
}

export function registerWorkspace(ws, home = aikHome()) {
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

/** What `aik list` shows: each recorded workspace with the engine version it is pinned to, or that it is gone. */
export function describeWorkspaces(home = aikHome()) {
  return readRegistry(home).map((w) => {
    let state = 'missing';
    let pinned = null;
    try {
      if (fs.existsSync(path.join(w.path, 'aik.config.yaml'))) {
        pinned = readLock(w.path)?.engine_version ?? null;
        state = pinned ? 'ok' : 'no-lock';
      }
    } catch { state = 'unreadable'; }
    return { ...w, state, pinned };
  });
}

// ---- the global /aik skill ---------------------------------------------------------------------------------------

export function globalSkillSource(engineRoot = ENGINE_ROOT) {
  return path.join(engineRoot, 'global', 'skills', 'aik', 'SKILL.md');
}

/** The skill is ours only if its folder holds just SKILL.md and that file carries the marker. */
export function globalSkillState(dir = path.join(globalSkillsDir(), 'aik')) {
  if (!fs.existsSync(dir)) return 'absent';
  const entries = fs.readdirSync(dir);
  const file = path.join(dir, 'SKILL.md');
  if (entries.length === 1 && entries[0] === 'SKILL.md' && fs.statSync(file).isFile() && fs.readFileSync(file, 'utf8').includes(SKILL_MARKER)) return 'ours';
  if (entries.length === 0) return 'absent';
  return 'foreign';
}

function clearAikSkillDir(dir) {
  let st;
  try { st = fs.lstatSync(dir); } catch { return { ok: true }; }
  if (st.isSymbolicLink()) {
    fs.rmSync(dir);
    return { ok: true };
  }
  if (st.isDirectory()) {
    fs.rmSync(dir, { recursive: true });
    return { ok: true };
  }
  return { ok: false };
}

/** Copies the skill in. Returns 'installed' | 'updated' | 'unchanged' | 'foreign' | 'forced' (nothing written when foreign). */
export function installGlobalSkill(engineRoot = ENGINE_ROOT, dir = path.join(globalSkillsDir(), 'aik'), { dryRun = false, force = false } = {}) {
  let state = globalSkillState(dir);
  let replacedForeign = false;
  if (state === 'foreign' && force) {
    if (dryRun) return 'forced';
    const cleared = clearAikSkillDir(dir);
    if (!cleared.ok) return 'foreign';
    replacedForeign = true;
    state = 'absent';
  }
  if (state === 'foreign') return 'foreign';
  const text = fs.readFileSync(globalSkillSource(engineRoot), 'utf8');
  if (!text.includes(SKILL_MARKER)) throw new Error('Engine bug: the global skill lacks its marker');
  const dest = path.join(dir, 'SKILL.md');
  const same = state === 'ours' && fs.readFileSync(dest, 'utf8') === text;
  let action = same ? 'unchanged' : (state === 'ours' ? 'updated' : 'installed');
  if (replacedForeign && (action === 'installed' || action === 'updated')) action = 'forced';
  else if (force && action === 'unchanged') action = 'forced';
  else if (force && action === 'updated') action = 'forced';
  if (dryRun) return action;
  if (action === 'installed' || action === 'updated' || action === 'forced') {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${dest}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, dest);
  }
  return action;
}
