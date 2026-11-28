// Which workspace does an `aik` command, or a `/aik-*` skill, act on? One answer, shared by the CLI and the skills
// (the skills call `aik resolve`), so a person gets the same workspace in a terminal and in chat.
//
// Order, stopping at the first step that yields exactly one workspace:
//   1. named: --ws <name>, else the AIK_WORKSPACE environment variable. A name is the registered workspace name, that name
//      without suffix -aik, -workspace, -kb, or -knowledge, or the team name, any case; a folder that holds a workspace also works. Unknown or
//      ambiguous is an error that lists the choices; it is never guessed.
//   2. context: the folder (or the file the person has open) is inside a workspace, however deep.
//   3. the default saved for this folder with `aik use` (a default set on an ancestor folder applies below it).
//   3b. from an umbrella folder (not inside a workspace, but one or more workspaces live under it, registered or not):
//       list them and ask; never pick one silently.
//   4. exactly one workspace is registered on this machine.
//   5. otherwise there is a choice to make: the CLI asks on a terminal, else lists the choices and exits non-zero; a skill
//      shows a question card.
// Nothing here writes to a workspace. The only thing it writes is the per-folder default, under the aik home.
import fs from 'node:fs';
import path from 'node:path';
import { isInside } from '../engine/scripts/lib/fs-safe.mjs';
import { loadConfig } from '../engine/scripts/lib/workspace.mjs';
import { readLock } from '../engine/scripts/lib/lock.mjs';
import { locateSkill, legacyNestedSkills } from '../engine/scripts/lib/skill-layout.mjs';
import { aikHome, describeWorkspaces } from './home.mjs';
import { compareVersions, ENGINE_ROOT } from './managed.mjs';
import { skillVerbs } from './globalskills.mjs';
import { frontDoorWords, resolveAudience, resolveField, resolveProfile } from '../engine/scripts/lib/profile.mjs';
import { standardsDir } from './globalrules.mjs';
import { resolveIntent } from './intent.mjs';
import { stripWorkspaceNameSuffix } from '../engine/scripts/lib/workspace-name.mjs';

/** Exit statuses of `aik resolve`. */
export const EXIT = { ok: 0, error: 1, choose: 3, badName: 4, none: 5 };

const DEFAULTS_FILE = 'defaults.json';

const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const isWorkspaceDir = (dir) => { try { return fs.statSync(path.join(dir, 'aik.config.yaml')).isFile(); } catch { return false; } };
const DISCOVER_SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'vendor', 'target']);

/** Workspace folders under `root` that hold aik.config.yaml, registered or not. Does not descend into a workspace. */
export function discoverLocalWorkspaces(root, { maxDepth = 12 } = {}) {
  const base = real(root);
  const found = [];
  const seen = new Set();
  const add = (dir) => {
    const p = real(dir);
    if (seen.has(p) || p === base) return;
    seen.add(p);
    found.push(p);
  };
  const walk = (dir, depth) => {
    if (depth > maxDepth) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const { name } = ent;
      if (name.startsWith('.')) continue;
      if (DISCOVER_SKIP.has(name)) continue;
      const child = path.join(dir, name);
      let childReal;
      try { childReal = real(child); } catch { continue; }
      if (isWorkspaceDir(childReal)) {
        add(childReal);
        continue;
      }
      walk(childReal, depth + 1);
    }
  };
  walk(base, 0);
  return found;
}

function mergeCandidates(folder, registered) {
  const byPath = new Map(registered.map((w) => [w.path, w]));
  for (const dir of discoverLocalWorkspaces(folder)) {
    const p = real(dir);
    if (!byPath.has(p)) byPath.set(p, describeWorkspace(p));
  }
  return [...byPath.values()];
}

function sortCandidates(folder, pool) {
  return [...pool].sort((a, b) => Number(isInside(folder, b.path)) - Number(isInside(folder, a.path)) || a.name.localeCompare(b.name));
}

function withUnderFolder(folder, list) {
  return list.map((w) => ({ ...w, under_folder: w.path !== folder && isInside(folder, w.path) }));
}

function returnChoose(folder, pool, context, staleDefault) {
  return { status: 'choose', candidates: withUnderFolder(folder, sortCandidates(folder, pool)), folder, context, staleDefault };
}

function isUmbrellaFolder(folder, registered) {
  return discoverLocalWorkspaces(folder).length > 0 || registered.some((w) => w.path !== folder && isInside(folder, w.path));
}

/** The nearest folder at or above `start` that holds aik.config.yaml, or null. */
export function findWorkspace(start = process.cwd()) {
  let dir = path.resolve(start);
  for (;;) {
    if (isWorkspaceDir(dir)) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** What a workspace is called here: { name, team, path, engine_version }. Reads aik.config.yaml and the lock; tolerates a broken one. */
export function describeWorkspace(dir) {
  const abs = real(dir);
  let cfg = {};
  try { cfg = loadConfig(abs, { check: false }) ?? {}; } catch { /* a workspace with a broken config is still listed by folder name */ }
  let pinned = null;
  try { pinned = readLock(abs)?.engine_version ?? null; } catch { /* no usable lock */ }
  return { name: String(cfg.workspace ?? path.basename(abs)), team: String(cfg.team ?? ''), path: abs, engine_version: pinned };
}

/** The workspaces recorded on this machine whose folder still exists, one per folder. */
export function registeredWorkspaces(home = aikHome()) {
  const seen = new Set();
  const out = [];
  for (const w of describeWorkspaces(home)) {
    if (w.state !== 'ok' && w.state !== 'no-lock') continue;
    if (seen.has(w.path)) continue;
    seen.add(w.path);
    out.push({ name: w.name, team: w.team, path: w.path, engine_version: w.pinned });
  }
  return out;
}

const normalizeName = (raw) => String(raw).trim().replace(/^@/, '').replace(/:$/, '').trim().toLowerCase();

/** The lower-case names a workspace answers to: its registered name, that name without a known suffix, and its team. */
export function aliasesOf(w) {
  const name = String(w.name).toLowerCase();
  const short = stripWorkspaceNameSuffix(name).toLowerCase();
  return new Set([name, short, String(w.team).toLowerCase()].filter(Boolean));
}

/** The workspaces of `pool` that `raw` names (see the header), one per folder. */
export function matchName(raw, pool) {
  const token = normalizeName(raw);
  if (!token) return [];
  const hits = pool.filter((w) => aliasesOf(w).has(token));
  if (/[\\/]|^[.~]/.test(token)) {
    // it may be a folder (a team name can hold a slash too, so a name match above still counts)
    const folder = real(path.resolve(String(raw).trim().replace(/^@/, '')));
    for (const w of pool.filter((x) => x.path === folder)) if (!hits.includes(w)) hits.push(w);
    if (!hits.length && isWorkspaceDir(folder)) hits.push(describeWorkspace(folder));
  }
  return hits;
}

// ---- the per-folder default: <aik home>/defaults.json ----------------------------------------------------------------
// [{ folder, workspace }]: both absolute. Machine-local, under the aik home, never in a repository.

const defaultsFile = (home) => path.join(home, DEFAULTS_FILE);

export function readDefaults(home = aikHome()) {
  const file = defaultsFile(home);
  if (!fs.existsSync(file)) return [];
  let data;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { throw new Error(`${file} is not valid JSON; fix or delete it (it only lists per-folder default workspaces)`); }
  const list = Array.isArray(data?.defaults) ? data.defaults : [];
  return list.filter((d) => d && typeof d.folder === 'string' && typeof d.workspace === 'string');
}

function writeDefaults(list, home) {
  fs.mkdirSync(home, { recursive: true });
  const tmp = `${defaultsFile(home)}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ defaults: list }, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, defaultsFile(home));
}

export function setDefault(folder, workspace, home = aikHome()) {
  const f = real(folder);
  const list = readDefaults(home).filter((d) => d.folder !== f);
  list.push({ folder: f, workspace: real(workspace) });
  writeDefaults(list, home);
  return { folder: f, workspace: real(workspace) };
}

/** Removes the default saved for exactly this folder. True if there was one. */
export function clearDefault(folder, home = aikHome()) {
  const f = real(folder);
  const list = readDefaults(home);
  const kept = list.filter((d) => d.folder !== f);
  if (kept.length === list.length) return false;
  writeDefaults(kept, home);
  return true;
}

/** The default that applies at `start`: the one saved on the nearest folder at or above it, or null. */
export function defaultFor(start, home = aikHome()) {
  const s = real(start);
  let best = null;
  for (const d of readDefaults(home)) {
    if (!isInside(d.folder, s)) continue;
    if (!best || d.folder.length > best.folder.length) best = d;
  }
  return best;
}

// ---- the resolver -----------------------------------------------------------------------------------------------------

/** The folder the choice is made from: `from` (a folder, or a file the person has open) else `cwd`. */
export function startFolder({ cwd = process.cwd(), from } = {}) {
  if (!from) return real(cwd);
  const abs = path.resolve(cwd, from);
  let target = abs;
  try { if (!fs.statSync(abs).isDirectory()) target = path.dirname(abs); } catch { target = path.dirname(abs); }
  return real(target);
}

/**
 * @returns {{ status: 'ok', workspace, how, via?, context, staleDefault? }
 *          | { status: 'choose', candidates, folder, context }
 *          | { status: 'bad-name', name, reason: 'unknown' | 'ambiguous', candidates, via }
 *          | { status: 'none', folder, context }}
 * `how` is 'named' | 'context' | 'default' | 'only'. `context` is the workspace the folder is inside, if any.
 */
export function resolveWorkspaceChoice({ cwd = process.cwd(), from, name, env = process.env, home = aikHome() } = {}) {
  const folder = startFolder({ cwd, from });
  const registered = registeredWorkspaces(home);
  const ctxDir = findWorkspace(folder);
  const context = ctxDir ? (registered.find((w) => w.path === real(ctxDir)) ?? describeWorkspace(ctxDir)) : null;

  const wanted = name ?? (env.AIK_WORKSPACE ? env.AIK_WORKSPACE : undefined);
  if (wanted !== undefined) {
    const via = name !== undefined ? '--ws' : 'AIK_WORKSPACE';
    const pool = context && !registered.some((w) => w.path === context.path) ? [...registered, context] : registered;
    const hits = matchName(wanted, pool);
    if (hits.length === 1) return { status: 'ok', workspace: hits[0], how: 'named', via, context };
    return { status: 'bad-name', name: String(wanted), reason: hits.length ? 'ambiguous' : 'unknown', candidates: hits.length ? hits : registered, via };
  }
  if (context) return { status: 'ok', workspace: context, how: 'context', context };

  let staleDefault = null;
  const saved = defaultFor(folder, home);
  if (saved) {
    const hit = registered.find((w) => w.path === saved.workspace) ?? (isDir(saved.workspace) && isWorkspaceDir(saved.workspace) ? describeWorkspace(saved.workspace) : null);
    if (hit) return { status: 'ok', workspace: hit, how: 'default', context, savedOn: saved.folder };
    staleDefault = saved;
  }
  if (isUmbrellaFolder(folder, registered)) return returnChoose(folder, mergeCandidates(folder, registered), context, staleDefault);
  if (registered.length === 1) return { status: 'ok', workspace: registered[0], how: 'only', context, staleDefault };
  if (!registered.length) return { status: 'none', folder, context, staleDefault };
  return returnChoose(folder, registered, context, staleDefault);
}

/** `Using workspace: pebble-aik (Pebble)`, unless the workspace was simply the one the folder is in. Null then. */
export function usingLine(r) {
  if (r.status !== 'ok') return null;
  if (r.context && r.context.path === r.workspace.path) return null;
  const w = r.workspace;
  return `Using workspace: ${w.name}${w.team ? ` (${w.team})` : ''}`;
}

const describeLine = (w) => `  ${w.name}  (${w.team || 'no team name'})  ${w.path}  [engine ${w.engine_version ?? '?'}]`;

/** The message when there is no single workspace to act on. `verb` names what was asked for, for the one-line "not in a workspace" case. */
export function explainFailure(r, verb = 'this') {
  if (r.status === 'none') {
    return `aik: "${verb}" runs inside a team workspace and this folder is not in one. Create one: aik init <name> [--team "<Team>"] (any folder name works; suffixes -aik, -workspace, -kb, -knowledge yield a short name). Or cd into your team's clone (aik list shows the ones on this machine; after a git clone, aik add <folder>).`;
  }
  if (r.status === 'bad-name') {
    const head = r.reason === 'ambiguous'
      ? `aik: "${r.name}" (${r.via}) matches more than one workspace:`
      : `aik: no workspace on this machine answers to "${r.name}" (${r.via}). A workspace answers to its registered name, that name without a known suffix (-aik, -workspace, -kb, -knowledge), or its team name.`;
    const tail = r.reason === 'ambiguous' ? '\nName its folder instead: --ws <folder>. (aik list shows them all.)' : '\nOne of these, or add yours with: aik add <folder>';
    return `${head}\n${r.candidates.map(describeLine).join('\n')}${tail}`;
  }
  const here = r.candidates.filter((w) => w.under_folder);
  const why = here.length > 1
    ? 'More than one workspace is under this folder'
    : here.length === 1
      ? 'A workspace lives under this folder'
      : 'More than one workspace is known on this machine';
  return [
    `aik: ${why}, and nothing says which one to use here.`,
    ...r.candidates.map(describeLine),
    'Name it for this command:   --ws <name>   (or set AIK_WORKSPACE=<name>)',
    `Or remember one for this folder and below:   aik use <name>${r.staleDefault ? `\n(The default saved for ${r.staleDefault.folder} points at a folder that is gone; aik use <name> replaces it.)` : ''}`,
  ].join('\n');
}

// ---- asking on a terminal ----------------------------------------------------------------------------------------------

export const isInteractive = () => Boolean(process.stdin.isTTY && process.stderr.isTTY);

const envTruthy = (v) => v === '1' || v === 'true' || v === 'yes';

/** True when an agent (explicit `AIK_AGENT=1`, Cursor, Claude Code, Codex, or Antigravity) runs aik; never block on readLineSync. */
export function isAgentMode(env = process.env) {
  if (envTruthy(env.AIK_AGENT)) return true;
  if (envTruthy(env.CURSOR_AGENT)) return true;
  if (envTruthy(env.CLAUDECODE) || Boolean(env.CLAUDE_CODE_ENTRYPOINT)) return true;
  if (envTruthy(env.CODEX_CI) || Boolean(env.CODEX_THREAD_ID) || Boolean(env.CODEX_SANDBOX)) return true;
  if (envTruthy(env.ANTIGRAVITY_AGENT) || envTruthy(env.GEMINI_CLI)) return true;
  return false;
}

/** Thrown by `pickWorkspace` when an agent must pick among several workspaces (same JSON as `aik resolve --json`). */
export class WorkspaceChooseError extends Error {
  constructor(report) {
    super(report.message);
    this.code = 'WORKSPACE_CHOOSE';
    this.report = report;
  }
}

/** One line from a file descriptor, read a byte at a time so nothing after the newline is consumed. */
export function readLineSync(fd = 0) {
  const bytes = [];
  const buf = Buffer.alloc(1);
  for (;;) {
    let n;
    try { n = fs.readSync(fd, buf, 0, 1, null); } catch (e) { if (e.code === 'EAGAIN') continue; if (e.code === 'EOF') break; throw e; }
    if (n === 0 || buf[0] === 10) break;
    bytes.push(buf[0]);
  }
  return Buffer.from(bytes).toString('utf8').replace(/\r$/, '');
}

/**
 * Ask which of `candidates`, then whether to remember it for `folder`. Returns the chosen workspace or null (nothing chosen).
 * `ask(prompt)` returns the person's answer; `say(line)` prints. Both default to the terminal.
 */
export function chooseInteractively(candidates, { folder, home = aikHome(), ask = (q) => { process.stderr.write(q); return readLineSync(0); }, say = (l) => console.error(l) } = {}) {
  say('More than one workspace is known on this machine. Which one is this for?');
  candidates.forEach((w, i) => say(`  ${i + 1}) ${w.name}  (${w.team || 'no team name'})  ${w.path}  [engine ${w.engine_version ?? '?'}]`));
  const answer = ask('Number or name (Enter to cancel): ').trim();
  if (!answer) return null;
  const byNumber = /^\d+$/.test(answer) ? candidates[Number(answer) - 1] : undefined;
  const hits = byNumber ? [byNumber] : matchName(answer, candidates);
  if (hits.length !== 1) { say(hits.length ? `"${answer}" matches more than one workspace.` : `"${answer}" is not one of the choices.`); return null; }
  const picked = hits[0];
  if (/^y(es)?$/i.test(ask(`Remember ${picked.name} for ${folder} and the folders below it? [y/N] `).trim())) {
    setDefault(folder, picked.path, home);
    say(`Saved. Change it with: aik use <name>   Remove it with: aik use --clear`);
  }
  return picked;
}

/** The workspace folder a CLI verb acts on, or throws an Error whose message is what to show. Prints the "Using workspace" line to stderr. */
export function pickWorkspace(verb, { cwd = process.cwd(), name, env = process.env, home = aikHome(), interactive = isInteractive(), ask, say = (l) => console.error(l) } = {}) {
  const r = resolveWorkspaceChoice({ cwd, name, env, home });
  if (r.status === 'choose') {
    if (isAgentMode(env)) throw new WorkspaceChooseError(resolveReport({ cwd, name, verb, env, home }));
    if (interactive) {
      const picked = chooseInteractively(r.candidates, { folder: r.folder, home, ask, say });
      if (!picked) throw new Error('aik: no workspace was chosen, so nothing ran.');
      say(`Using workspace: ${picked.name}${picked.team ? ` (${picked.team})` : ''}`);
      return picked.path;
    }
  }
  if (r.status !== 'ok') throw new Error(explainFailure(r, verb));
  const line = usingLine(r);
  if (line) say(line);
  return r.workspace.path;
}

// ---- aik resolve ------------------------------------------------------------------------------------------------------------

/** The skill file to follow for `verb` in `workspace`, with the sentence to say when the workspace is on an older engine. */
export function skillFor(workspace, verb) {
  if (!skillVerbs().includes(verb)) throw new Error(`"${verb}" is not an aik skill. They are: ${skillVerbs().join(', ')}.`);
  const found = locateSkill(workspace.path, verb);
  const upgrade = '`aik update`';
  const pinned = workspace.engine_version ? ` (it is on engine ${workspace.engine_version})` : '';
  if (found.layout === 'current') return { layout: 'current', file: found.file, message: null };
  if (found.layout === 'legacy') return { layout: 'legacy', file: found.file, message: `${workspace.name}${pinned} still keeps this skill in .cursor/skills/aik-${verb}/, the layout before 0.10.0. Following it for now; run ${upgrade}, to move it to .aik/skills/ (the nested copy can hide the global /aik-${verb} command in Cursor).` };
  return { layout: 'missing', file: null, message: `${workspace.name}${pinned} has no ${verb} skill: its engine predates ${compareVersions(workspace.engine_version ?? '0.0.0', '0.10.0') < 0 ? '.aik/skills/' : `the ${verb} skill`}. Run ${upgrade}, then try again. Nothing was done.` };
}

/** What `aik resolve` reports, as one object. `exit` is the status the command ends with. */
export function resolveReport({ cwd = process.cwd(), from, name, verb, env = process.env, home = aikHome() } = {}) {
  const r = resolveWorkspaceChoice({ cwd, from, name, env, home });
  if (r.status === 'ok') {
    let knowledge;
    try {
      const cfg = loadConfig(r.workspace.path);
      knowledge = {
        profile: resolveProfile(cfg),
        audience: resolveAudience(cfg),
        ...(resolveField(cfg) ? { field: resolveField(cfg) } : {}),
        everyday_words: frontDoorWords(cfg),
      };
    } catch { /* config unreadable */ }
    const out = {
      status: 'ok',
      exit: EXIT.ok,
      workspace: r.workspace,
      how: r.how,
      ...(r.via ? { via: r.via } : {}),
      using_line: usingLine(r),
      legacy_nested_skills: legacyNestedSkills(r.workspace.path),
      standards_dir: standardsDir(ENGINE_ROOT),
      ...(knowledge ? { knowledge } : {}),
    };
    if (verb) out.skill = skillFor(r.workspace, verb);
    return out;
  }
  const folder = r.folder ?? startFolder({ cwd, from });
  if (r.status === 'choose') return { status: 'choose', exit: EXIT.choose, folder, candidates: r.candidates, message: explainFailure(r, verb ?? 'resolve'), remember: `aik use <name> --folder ${folder}` };
  if (r.status === 'bad-name') return { status: r.reason === 'ambiguous' ? 'ambiguous-name' : 'unknown-name', exit: EXIT.badName, name: r.name, via: r.via, candidates: r.candidates, message: explainFailure(r, verb ?? 'resolve') };
  return { status: 'none', exit: EXIT.none, folder, candidates: [], message: explainFailure(r, verb ?? 'resolve') };
}

/** Text form of a report for a person at a terminal. */
export function formatReport(rep) {
  if (rep.status !== 'ok') return rep.message;
  const w = rep.workspace;
  const how = { named: `named with ${rep.via}`, context: 'this folder is inside it', default: 'the default saved for this folder (aik use)', only: 'the only workspace on this machine' }[rep.how];
  const lines = [`Workspace: ${w.name}${w.team ? ` (${w.team})` : ''}`, `  path     ${w.path}`, `  engine   ${w.engine_version ?? '?'}`, `  chosen   ${how}`];
  if (rep.skill) lines.push(`  skill    ${rep.skill.file ?? 'none'}${rep.skill.message ? `\n  note     ${rep.skill.message}` : ''}`);
  if (rep.legacy_nested_skills.length) lines.push(`  warning  old nested skills in .cursor/skills/ (${rep.legacy_nested_skills.join(', ')}) can hide the global commands: run aik update`);
  return lines.join('\n');
}

// ---- aik use ----------------------------------------------------------------------------------------------------------------

/** `aik use [<name>] [--clear] [--folder <dir>]`. Returns { exit, lines }. */
export function useCommand({ name, clear = false, folder, cwd = process.cwd(), home = aikHome() } = {}) {
  const dir = real(path.resolve(cwd, folder ?? '.'));
  if (clear && name) return { exit: 1, lines: ['aik use: give a name or --clear, not both.'] };
  if (clear) {
    if (clearDefault(dir, home)) return { exit: 0, lines: [`Cleared the default workspace for ${dir}.`] };
    const inherited = defaultFor(dir, home);
    return { exit: 0, lines: [inherited ? `No default is saved for ${dir}. The one that applies here was saved for ${inherited.folder}; clear that with: aik use --clear --folder ${inherited.folder}` : `No default is saved for ${dir}; nothing to clear.`] };
  }
  const registered = registeredWorkspaces(home);
  if (!name) {
    const d = defaultFor(dir, home);
    if (!d) return { exit: 0, lines: [`No default workspace is saved for ${dir}.`, 'Save one with: aik use <name>'] };
    const w = registered.find((x) => x.path === d.workspace);
    const label = w ? `${w.name} (${w.team})` : `${d.workspace} (folder not found)`;
    return { exit: 0, lines: [`Default workspace for ${dir}: ${label}${d.folder === dir ? '' : `, saved for ${d.folder}`}`, 'Remove it with: aik use --clear'] };
  }
  const ctx = findWorkspace(dir);
  const pool = ctx && !registered.some((w) => w.path === real(ctx)) ? [...registered, describeWorkspace(ctx)] : registered;
  const hits = matchName(name, pool);
  if (hits.length !== 1) {
    const r = { status: 'bad-name', name, reason: hits.length ? 'ambiguous' : 'unknown', candidates: hits.length ? hits : registered, via: 'aik use' };
    return { exit: 1, lines: [explainFailure(r)] };
  }
  const w = hits[0];
  setDefault(dir, w.path, home);
  const lines = [`Saved: in ${dir} and the folders below it, aik uses ${w.name}${w.team ? ` (${w.team})` : ''}.`, 'Change it with: aik use <name>   Remove it with: aik use --clear'];
  if (findWorkspace(dir)) lines.push(`Note: ${dir} is inside a workspace, and a workspace you are inside always wins. The default matters for the folders around it.`);
  return { exit: 0, lines };
}
