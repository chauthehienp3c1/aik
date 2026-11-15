// `atlas <verb>`: run the matching script of the workspace you are in.
//
// The script that runs is the WORKSPACE's own copy (scripts/<name>.mjs), never the installed engine's, because a
// workspace pins an engine version and its scripts, skills and checks have to behave as that version says.
// Nothing here re-implements a script or decides for it: the arguments go through unchanged, as an array (no shell),
// the child inherits stdin/stdout/stderr (so a script that requires a person at a terminal still sees whether there
// is one, and cannot be given a fake one), and its exit status becomes ours.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { isInside } from '../engine/scripts/lib/fs-safe.mjs';
import { readLock } from '../engine/scripts/lib/lock.mjs';
import { VERBS } from '../engine/scripts/lib/cli-hint.mjs';

export { VERBS };

const SCRIPT_NAME = /^[a-z][a-z0-9-]{0,40}$/;

/** The nearest folder at or above `start` that holds atlas.config.yaml, or null. */
export function findWorkspace(start = process.cwd()) {
  let dir = path.resolve(start);
  for (;;) {
    try { if (fs.statSync(path.join(dir, 'atlas.config.yaml')).isFile()) return dir; } catch { /* keep climbing */ }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export const notInWorkspace = (what) =>
  `atlas: "${what}" runs inside a team workspace and this folder is not in one. Create one: atlas init <team>-atlas --team "<Team>". Or cd into your team's clone (atlas list shows the ones on this machine; after a git clone, atlas add <folder>).`;

/**
 * `--workspace <dir>` (or `--workspace=<dir>`) before a bare `--`: returns the arguments without it, or throws if it names a
 * workspace other than the one we are in (that one's scripts are the ones that must run, so the person has to cd there).
 * Naming the workspace you are already in is harmless, and the scripts' own help says the option exists, so it is accepted.
 */
function withoutOwnWorkspace(args, ws, cwd) {
  const here = fs.realpathSync(ws);
  const same = (dir) => { try { return fs.realpathSync(path.resolve(cwd, dir)) === here; } catch { return false; } };
  const kept = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') { kept.push(...args.slice(i)); break; }
    if (a === '--workspace' || a.startsWith('--workspace=')) {
      const value = a === '--workspace' ? args[++i] : a.slice('--workspace='.length);
      if (value !== undefined && same(value)) continue;
      throw new Error(`atlas runs in the workspace you are in (${ws}); drop --workspace, or cd into the other one.`);
    }
    kept.push(a);
  }
  return kept;
}

/**
 * Run scripts/<script>.mjs of the workspace containing `cwd`, with `args` passed through untouched.
 * Returns the exit status to use (the script's own). Throws an Error whose message is the one line to show.
 */
export function runWorkspaceScript(script, args, { cwd = process.cwd(), verb = script, stdio = 'inherit', env = process.env } = {}) {
  if (!SCRIPT_NAME.test(script)) throw new Error(`"${script}" is not a script name (lowercase letters, digits and hyphens; see the scripts/ folder of the workspace)`);
  const ws = findWorkspace(cwd);
  if (!ws) throw new Error(notInWorkspace(verb));
  args = withoutOwnWorkspace(args, ws, cwd);

  const file = path.join(ws, 'scripts', `${script}.mjs`);
  let real;
  try { real = fs.realpathSync(file); } catch { real = null; }
  if (!real || !fs.statSync(real).isFile()) {
    let pinned = null;
    try { pinned = readLock(ws)?.engine_version ?? null; } catch { /* no lock */ }
    throw new Error(`this workspace has no scripts/${script}.mjs${pinned ? ` (it is on engine ${pinned})` : ''}. If it is an older workspace, run: atlas upgrade "${ws}"`);
  }
  if (!isInside(path.join(fs.realpathSync(ws), 'scripts'), real)) throw new Error(`scripts/${script}.mjs points outside the workspace's scripts folder; refusing to run it`);

  const r = spawnSync(process.execPath, [real, '--workspace', ws, ...args], { cwd, stdio, env: { ...env, ATLAS_CLI: '1' } });
  if (r.error) throw new Error(`could not start ${script}: ${r.error.message}`);
  if (r.signal) return 128 + (os.constants.signals[r.signal] ?? 0);
  return r.status ?? 1;
}
