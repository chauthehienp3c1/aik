// `aik <verb>`: run the matching script of the workspace it acts on (the one you are in, or the one `--ws`, AIK_WORKSPACE,
// a folder default or the only registered workspace names: see resolve.mjs).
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
import { legacyNestedSkills } from '../engine/scripts/lib/skill-layout.mjs';
import { findWorkspace, pickWorkspace, explainFailure, WorkspaceChooseError, isAgentMode } from './resolve.mjs';
import { ENGINE_ROOT } from './managed.mjs';

export { VERBS, findWorkspace };

const SCRIPT_NAME = /^[a-z][a-z0-9-]{0,40}$/;

export const notInWorkspace = (what) => explainFailure({ status: 'none' }, what);

/**
 * `--ws <name>` (or `--ws=<name>`) before a bare `--`: the workspace to act on. Returns it and the arguments without it.
 * It is aik's own flag and is not passed to the script; after a bare `--` the words belong to the script.
 */
export function takeWsFlag(args) {
  const kept = [];
  let name;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') { kept.push(...args.slice(i)); break; }
    if (a === '--ws' || a.startsWith('--ws=')) {
      const value = a === '--ws' ? args[++i] : a.slice('--ws='.length);
      if (value === undefined || value === '' || value.startsWith('--')) throw new Error('aik: --ws needs a workspace name (aik list shows them).');
      name = value;
      continue;
    }
    kept.push(a);
  }
  return { name, args: kept };
}

/**
 * `--workspace <dir>` (or `--workspace=<dir>`) before a bare `--`: returns the arguments without it, or throws if it names a
 * workspace other than the one chosen (that one's scripts are the ones that must run, so the person names it with --ws).
 * Naming the workspace that was chosen is harmless, and the scripts' own help says the option exists, so it is accepted.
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
      throw new Error(`aik runs in the workspace it chose (${ws}); drop --workspace, or pick the other one with --ws <name> (or cd into it).`);
    }
    kept.push(a);
  }
  return kept;
}

/**
 * Run scripts/<script>.mjs of the workspace chosen for `cwd` (see resolve.mjs; `wsName` is the --ws value), with `args` passed
 * through untouched. Returns the exit status to use (the script's own). Throws an Error whose message is what to show.
 */
export function runWorkspaceScript(script, args, { cwd = process.cwd(), verb = script, stdio = 'inherit', env = process.env, wsName, home, interactive, ask, say } = {}) {
  if (!SCRIPT_NAME.test(script)) throw new Error(`"${script}" is not a script name (lowercase letters, digits and hyphens; see the scripts/ folder of the workspace)`);
  let ws;
  try {
    ws = pickWorkspace(verb, { cwd, name: wsName, env, home, interactive, ask, say });
  } catch (e) {
    if (e instanceof WorkspaceChooseError) {
      console.log(JSON.stringify(e.report, null, 2));
      return e.report.exit;
    }
    throw e;
  }
  args = withoutOwnWorkspace(args, ws, cwd);
  if (verb === 'status') {
    // The pinned status script of an older workspace cannot know about this, so the command says it (to stderr: stdout stays the script's).
    const nested = legacyNestedSkills(ws);
    if (nested.length) (say ?? ((l) => console.error(l)))(`note: this workspace still has skills in .cursor/skills/ (${nested.join(', ')}). Cursor shows them instead of the global /aik-* commands of the same name. \`aik update\` moves them to .aik/skills/.`);
  }

  const file = path.join(ws, 'scripts', `${script}.mjs`);
  let real;
  try { real = fs.realpathSync(file); } catch { real = null; }
  if (!real || !fs.statSync(real).isFile()) {
    let pinned = null;
    try { pinned = readLock(ws)?.engine_version ?? null; } catch { /* no lock */ }
    throw new Error(`this workspace has no scripts/${script}.mjs${pinned ? ` (it is on engine ${pinned})` : ''}. If it is an older workspace, run: aik update`);
  }
  if (!isInside(path.join(fs.realpathSync(ws), 'scripts'), real)) throw new Error(`scripts/${script}.mjs points outside the workspace's scripts folder; refusing to run it`);

  const childEnv = { ...env, AIK_CLI: '1', AIK_ENGINE_ROOT: ENGINE_ROOT }; // the url adapter uses the engine's HTML converter when it is started this way
  if (isAgentMode(env)) childEnv.AIK_AGENT = '1';
  const r = spawnSync(process.execPath, [real, '--workspace', ws, ...args], { cwd, stdio, env: childEnv });
  if (r.error) throw new Error(`could not start ${script}: ${r.error.message}`);
  if (r.signal) return 128 + (os.constants.signals[r.signal] ?? 0);
  return r.status ?? 1;
}
