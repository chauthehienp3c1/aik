// aik self-update: move the installed engine (a git checkout in $AIK_HOME/engine) to a release tag.
// It touches only that checkout and the machine-wide Cursor skills (/aik and one /aik-<verb> router per verb, only the
// folders it owns). It never touches a workspace: that is `aik upgrade`.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ENGINE_ROOT, engineInfo, compareVersions } from './managed.mjs';
import { aikHome, describeWorkspaces } from './home.mjs';
import { installGlobalSkills, summarizeRows } from './globalskills.mjs';
import { diagnosePath, describeProblem, repairPath } from './pathsetup.mjs';

const RELEASE_TAG = /^v\d+\.\d+\.\d+$/;
const ANY_TAG = /^v\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/;

const scrub = (s) => String(s).replace(/(https?:\/\/)[^/@\s]+@/g, '$1');

function git(args, cwd, viaGh = false) {
  const pre = viaGh ? ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential'] : [];
  return spawnSync('git', [...pre, ...args], { cwd, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
}

function ghLoggedIn() {
  const r = spawnSync('gh', ['auth', 'status'], { encoding: 'utf8' });
  return !r.error && r.status === 0;
}

/** Fetch tags. Anonymous first (the engine is public); if that fails and `gh` is logged in, once more with gh's credentials (a private fork). */
function fetchTags(root) {
  let r = git(['fetch', '--tags', '--force', '--quiet', 'origin'], root);
  if (r.status === 0) return;
  if (ghLoggedIn()) {
    const r2 = git(['fetch', '--tags', '--force', '--quiet', 'origin'], root, true);
    if (r2.status === 0) return;
    r = r2;
  }
  throw new Error(`Could not fetch releases from the engine's remote:\n  ${scrub(r.stderr).trim().split('\n').join('\n  ')}\nIf the engine repository is private, log in with \`gh auth login\` and try again.`);
}

/** Install or refresh the machine-wide Cursor skills from the engine at `root`, and say what happened. */
function refreshGlobalSkills(root, log) {
  const { line, notes } = summarizeRows(installGlobalSkills({ engineRoot: root }));
  for (const n of notes) log(`note: ~/.cursor/skills/${n}.`);
  log(`Cursor commands (/aik and /aik-<verb>, from any folder): ${line}.`);
}

/** Move the engine, then make sure the command can be found: report with --check, repair otherwise. */
export function selfUpdate(opts = {}) {
  const { check = false, log = console.log, engineRoot = ENGINE_ROOT, home = aikHome(), env = process.env } = opts;
  const result = updateEngine(opts);
  const diag = diagnosePath({ engineRoot, aikHomeDir: home, env });
  if (diag?.state === 'not-on-path') {
    if (check) log(`warning: ${describeProblem(diag, env)}`);
    else repairPath({ diag, env, log });
  }
  return result;
}

function updateEngine({ to, check = false, log = console.log, engineRoot = ENGINE_ROOT, home = aikHome() } = {}) {
  const root = fs.realpathSync(engineRoot);
  const installed = path.join(fs.existsSync(home) ? fs.realpathSync(home) : home, 'engine');
  if (root !== installed) {
    throw new Error(`This engine is at ${root}, not in the aik home (${installed}), so self-update will not touch it. If it is a clone you manage yourself, update it with git (git fetch --tags; git checkout vX.Y.Z).`);
  }
  if (!fs.existsSync(path.join(root, '.git'))) throw new Error(`${root} is not a git checkout; run the installer again.`);
  if (to !== undefined && !ANY_TAG.test(to)) throw new Error(`--to takes a release tag like v0.4.0, not "${to}"`);

  const dirty = git(['status', '--porcelain'], root).stdout.trim();
  if (dirty) throw new Error(`The installed engine has local changes (${root}); self-update will not discard them. Remove or commit them, or run the installer again.`);

  const current = engineInfo(root).version;
  fetchTags(root);

  let target = to;
  if (!target) {
    const tags = git(['tag', '--list', 'v*'], root).stdout.split('\n').map((t) => t.trim()).filter((t) => RELEASE_TAG.test(t));
    if (!tags.length) throw new Error('No release tags found in the engine checkout.');
    tags.sort((a, b) => compareVersions(a.slice(1), b.slice(1)));
    target = tags[tags.length - 1];
  }
  const exists = git(['rev-parse', '--verify', '--quiet', `refs/tags/${target}^{commit}`], root);
  if (exists.status !== 0) throw new Error(`No release ${target} in the engine's remote.`);

  const targetVersion = target.slice(1);
  const cmp = compareVersions(targetVersion, current);
  if (cmp === 0) {
    log(`aik is already at ${current}.`);
    // Idempotent, and it is how a machine that came from an engine without the per-verb commands gets them: run self-update once more.
    if (!check) refreshGlobalSkills(root, log);
    return { changed: false, from: current, to: current };
  }
  if (cmp < 0 && !to) { log(`aik is at ${current}, which is newer than the latest release (${target}); nothing to do.`); return { changed: false, from: current, to: current }; }
  if (check) { log(`aik ${current} is installed; ${target} is available. Run \`aik self-update\` to move to it.`); return { changed: false, from: current, to: targetVersion, available: true }; }
  if (cmp < 0) log(`note: ${target} is older than the installed ${current}. A workspace already upgraded past ${targetVersion} will refuse to use it.`);

  const co = git(['checkout', '--quiet', '--detach', `refs/tags/${target}`], root);
  if (co.status !== 0) throw new Error(`git checkout of ${target} failed:\n  ${scrub(co.stderr).trim()}`);
  const now = engineInfo(root).version;
  if (now !== targetVersion) log(`warning: the ${target} checkout reports version ${now}`);
  log(`aik ${current} -> ${now}`);

  refreshGlobalSkills(root, log);

  let behind = [];
  try { behind = describeWorkspaces(home).filter((w) => w.state === 'ok' && compareVersions(w.pinned, now) < 0); } catch { /* the record is optional */ }
  if (behind.length) {
    log('Workspaces on this machine that are on an older engine (each moves with `aik upgrade <folder>`, then a pull request):');
    for (const w of behind) log(`  ${w.name}  ${w.path}  (engine ${w.pinned})`);
  } else {
    log('To bring a workspace up to this engine: `aik upgrade <folder>`, review the diff, open a pull request.');
  }
  return { changed: true, from: current, to: now };
}
