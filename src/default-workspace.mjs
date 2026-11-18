// The default workspace: when `aik ingest` is run with no workspace anywhere on this machine, one is created at ~/aik-knowledge
// (or $AIK_KNOWLEDGE_DIR, an absolute path; for tests and for people who want it elsewhere) and recorded, with no questions asked.
// It is an ordinary workspace: the next `aik ingest` finds it as the only one on this machine. It stays on this computer.
import os from 'node:os';
import path from 'node:path';
import { NAME_RE } from '../engine/scripts/lib/fs-safe.mjs';
import { initWorkspace } from './init.mjs';
import { classifyWorkspaceFolder, errorNotStarterForInit } from './starter-workspace.mjs';
import { registerWorkspace, aikHome } from './home.mjs';

export const DEFAULT_WORKSPACE_NAME = 'aik-knowledge';
export const DEFAULT_TEAM = 'My knowledge';

/** Where the default workspace lives. */
export function defaultKnowledgeDir(env = process.env) {
  const given = env.AIK_KNOWLEDGE_DIR;
  if (given) {
    if (!path.isAbsolute(given)) throw new Error('AIK_KNOWLEDGE_DIR must be an absolute path');
    return path.resolve(given);
  }
  return path.join(os.homedir(), DEFAULT_WORKSPACE_NAME);
}

/**
 * Make sure the default workspace exists and is recorded. Returns { path, created }.
 * A folder that is already a workspace (for example the record was lost) is recorded and used, not recreated; a folder that holds
 * something else is an error that says how to choose another place.
 */
export function ensureDefaultWorkspace({ env = process.env, home = aikHome(env) } = {}) {
  const dir = defaultKnowledgeDir(env);
  const kind = classifyWorkspaceFolder(dir);
  if (kind === 'not-dir') throw new Error(`${dir} exists and is not a folder. Set AIK_KNOWLEDGE_DIR to another absolute path, or name a workspace with --ws.`);
  if (kind === 'other') throw new Error(`${errorNotStarterForInit(dir)}\n  (aik wanted to create your knowledge folder there; set AIK_KNOWLEDGE_DIR to another absolute path to put it elsewhere.)`);
  if (kind === 'workspace') {
    registerWorkspace(dir, home);
    return { path: dir, created: false };
  }
  const base = path.basename(dir);
  const name = NAME_RE.test(base) ? base : DEFAULT_WORKSPACE_NAME;
  const r = initWorkspace(name, dir, { team: DEFAULT_TEAM, git: true });
  registerWorkspace(r.target, home);
  return { path: r.target, created: true };
}
