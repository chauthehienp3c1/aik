// aik update: keep everything on this machine current in one run.
//   1. move the installed engine (a git checkout in $AIK_HOME/engine) to a release tag or main HEAD;
//   2. install or refresh the machine-wide Cursor skills (/aik and one /aik-<verb> router per verb, only the folders it owns) and the
//      always-applied professional-work rule (Cursor always; Claude Code, Codex and Antigravity only if their folder exists; only what it owns);
//   3. bring every workspace in the record (`aik list`) up to that engine, with the logic and the safety of `aik upgrade`.
// Steps 2 and 3 run from the NEW engine: after the checkout the command starts the new `bin/aik` with the hidden
// `--after-move <old version>` flag, because this process still holds the old code. It never runs git in a workspace:
// the refreshed files are ordinary uncommitted changes in the workspace's repository.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ENGINE_ROOT, engineInfo, compareVersions } from './managed.mjs';
import { aikHome, describeWorkspaces, isInstalledEngine } from './home.mjs';
import { installAllGlobalSkills, summarizeAllSkillRows } from './globalskills.mjs';
import { installGlobalRules, summarizeRuleRows } from './globalrules.mjs';
import { diagnosePath, describeProblem, repairPath } from './pathsetup.mjs';
import { upgradeWorkspace } from './upgrade.mjs';
import { applyReleaseUpdate, applyMainChannelUpdate, gitHead } from './engine-release.mjs';
import { readUpdateState, writeInstallChannel } from './update-state.mjs';
import { installEngineDeps, engineDepsState } from './engine-deps.mjs';
import { writeDepsStatus, depsFixLine, depsDoctorLine } from './deps-status.mjs';
import { createUpdateLog, formatChannelStepDetail, POST_HANDOVER_STEPS } from './update-log.mjs';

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

function shortSha(commit) {
  return commit ? commit.slice(0, 7) : '?';
}

function listReleaseTags(root) {
  const tags = git(['tag', '--list', 'v*'], root).stdout.split('\n').map((t) => t.trim()).filter((t) => RELEASE_TAG.test(t));
  tags.sort((a, b) => compareVersions(a.slice(1), b.slice(1)));
  return tags;
}

/** Fetch tags. Anonymous first (the engine is public); if that fails and `gh` is logged in, once more with gh's credentials (a private fork). */
function fetchTags(root, env = process.env) {
  const local = String(env.AIK_ENGINE_SOURCE ?? '').trim();
  const fromLocal = local && path.isAbsolute(local) && fs.existsSync(path.join(local, 'package.json'));
  const remote = fromLocal ? local : 'origin';
  const privateFork = !fromLocal;
  let r = git(['fetch', '--tags', '--force', '--quiet', remote], root);
  if (r.status === 0) return;
  if (privateFork && ghLoggedIn()) {
    const r2 = git(['fetch', '--tags', '--force', '--quiet', 'origin'], root, true);
    if (r2.status === 0) return;
    r = r2;
  }
  const where = fromLocal ? local : "the engine's remote";
  throw new Error(`Could not fetch releases from ${where}:\n  ${scrub(r.stderr).trim().split('\n').join('\n  ')}\nIf the engine repository is private, log in with \`gh auth login\` and try again.`);
}

/** Install or refresh the machine-wide agent skills (Cursor always; Claude Code, Codex and Antigravity when their folder exists) from the engine at `root`, and say what happened. */
export function refreshGlobalSkills(root, log, { check = false, force = false, requireInstalled = false, home = aikHome() } = {}) {
  try {
    if (requireInstalled) {
      const { ok, installed } = isInstalledEngine(root, home);
      if (!ok) {
        log(`Cursor commands (/aik and /aik-<verb>): not installed, because this aik is not the engine in the aik home (${installed}). Run \`aik update\` (or the installer) from the installed aik to install them.`);
        return;
      }
    }
    const { cursorLine, otherLine, notes } = summarizeAllSkillRows(installAllGlobalSkills({ engineRoot: root, dryRun: check, force }), { check, force });
    for (const n of notes) log(`note: ${n}.`);
    log(`Cursor commands (/aik and /aik-<verb>, from any folder): ${cursorLine}.`);
    if (otherLine) log(`Other agent commands (/aik and /aik-<verb>, from any folder): ${otherLine}.`);
  } catch (e) {
    log(`note: the global agent commands could not be ${check ? 'checked' : 'installed'}: ${String(e.message).split('\n')[0]}`);
  }
}

/**
 * The engine's document libraries (the readers `aik ingest <item...>` uses), for the installed engine only. The release install already
 * puts them there; this covers an engine that was already at the newest release but never had them. A failure is reported and `aik update`
 * exits non-zero, the rest of the update still runs.
 * @returns {boolean} true when the libraries are in place (or not applicable)
 */
export function refreshEngineDeps(root, log, { check = false, requireInstalled = true, home = aikHome(), env = process.env, ulog } = {}) {
  if (requireInstalled && !isInstalledEngine(root, home).ok) return { ok: true, degraded: false };
  if (check) {
    const state = engineDepsState(root, { home });
    if (state === 'missing') log('Engine libraries (Word, Excel, PDF and HTML readers): not installed; `aik update` installs them (needs network access to the npm registry).');
    ulog?.depsSkipped(state === 'current' || state === 'degraded' ? 'already installed' : 'not installed yet');
    return { ok: state !== 'missing', degraded: state === 'degraded' };
  }
  const r = installEngineDeps({ engineRoot: root, env, home });
  if (r.status === 'failed') {
    log(`warning: ${r.message}`);
    ulog?.depsFailed('npm install failed', depsFixLine(root));
    return { ok: false, degraded: false };
  }
  if (r.status === 'degraded') {
    ulog?.depsDegraded(`degraded (${(r.disabledTypes ?? []).join(', ')} ingest disabled)`);
    ulog?.loud(`Document libraries could not be installed. Ingest of office/PDF/HTML/zip files is disabled. ${depsFixLine(root)}`);
    return { ok: true, degraded: true };
  }
  if (r.status === 'installed') {
    log('Engine libraries (Word, Excel, PDF and HTML readers): installed.');
    ulog?.depsOk('installed');
    writeDepsStatus(home, { status: 'installed' });
  } else if (r.status === 'skipped') {
    log(`Engine libraries: skipped (${r.message}).`);
    ulog?.depsSkipped(r.message);
  } else ulog?.depsOk('current');
  return { ok: true, degraded: false };
}

/**
 * Install or refresh the always-applied professional-work rule from the engine at `root`, and say what happened. With `check` nothing is
 * written. A failure here is reported and does not stop the workspaces from being updated.
 */
export function refreshGlobalRules(root, log, { check = false, force = false, requireInstalled = false, home = aikHome() } = {}) {
  try {
    if (requireInstalled) {
      const { ok, installed } = isInstalledEngine(root, home);
      if (!ok) {
        log(`Professional-work rule: not installed, because this aik is not the engine in the aik home (${installed}). Run \`aik update\` (or the installer) from the installed aik to install it.`);
        return;
      }
    }
    const { line, notes, written } = summarizeRuleRows(installGlobalRules({ engineRoot: root, dryRun: check, force }), { check });
    for (const n of notes) log(`note: ${n}.`);
    log(`Professional-work rule (always applied, from any folder): ${line}.`);
    for (const w of written) log(`  wrote ${w}`);
  } catch (e) {
    log(`note: the professional-work rule could not be ${check ? 'checked' : 'installed'}: ${String(e.message).split('\n')[0]}`);
  }
}

/**
 * Bring every recorded workspace level with the engine at `engineRoot`. A folder that is gone, is not a workspace, or fails does not
 * stop the others. Returns { failed } (how many were not brought level).
 */
export async function updateWorkspaces({ log = console.log, engineRoot = ENGINE_ROOT, home = aikHome(), check = false, force = false } = {}) {
  let list;
  try { list = describeWorkspaces(home); } catch (e) { log(`Workspaces: could not read the record (${e.message}).`); return { failed: 1 }; }
  if (!list.length) { log('Workspaces: none recorded on this machine (aik init or aik add records one).'); return { failed: 0 }; }
  const version = engineInfo(engineRoot).version;
  let failed = 0;
  log(`Workspaces (${list.length}):`);
  for (const w of list) {
    const label = `  ${w.name}  ${w.path}`;
    if (w.state !== 'ok') {
      if (!fs.existsSync(w.path)) {
        log(`warning: ${label}: folder not found; skipped (drop it from the record with: aik remove ${w.name})`);
        continue;
      }
      failed++;
      const why = { missing: 'has no aik.config.yaml (move it back, or record it again with aik add)', 'no-lock': 'it has no .aik/engine.lock.json, so the engine files cannot be told apart from the team\'s (was it created by aik init?)' }[w.state] ?? `it could not be read (${w.state})`;
      log(`${label}: skipped, ${why}`);
      continue;
    }
    const quiet = [];
    try {
      const r = await upgradeWorkspace(w.path, { check, force, log: (l) => quiet.push(l), engineRoot });
      if (check) {
        if (r.changes > 0) { failed++; log(`${label}: ${force ? 'would be forced' : 'behind'} (engine ${w.pinned}); \`aik update${force ? ' --force' : ''}\` brings it to ${version}`); } else log(`${label}: already current (engine ${version})`);
      } else if (!r.applied) {
        log(`${label}: already current (engine ${version})`);
      } else {
        const edited = force ? 0 : new Set(r.plan.edited).size;
        const what = force ? `forced ${r.changes} engine file${r.changes === 1 ? '' : 's'} at engine ${version}` : (w.pinned === version ? `refreshed ${r.changes} engine change${r.changes === 1 ? '' : 's'} at engine ${version}` : `upgraded from ${w.pinned} to ${version}`);
        log(`${label}: ${what}${edited ? `; ${edited} hand-edited engine file${edited === 1 ? '' : 's'} saved under .aik/backup/ first` : ''}`);
        for (const l of quiet) if (/^ {2}(migration:|new in this release)/.test(l)) log(`  ${l}`);
        log('    the changed files are uncommitted in this workspace\'s repository: commit them when convenient (git was not touched)');
      }
    } catch (e) {
      failed++;
      log(`${label}: skipped, ${String(e.message).split('\n')[0]}`);
    }
  }
  if (failed) log(`${failed} of ${list.length} workspace${list.length === 1 ? '' : 's'} ${check ? 'not current' : 'not brought level'}; the others were done.`);
  return { failed };
}

/**
 * The whole command. Returns { exit, changed, from, to }. `movedFrom` is set only by the new engine's own hand-over (see handOver).
 * With `check` nothing is written: the engine, the commands and the workspaces are only reported on.
 */
export async function update(opts = {}) {
  const { check = false, force = false, log = console.log, engineRoot = ENGINE_ROOT, home = aikHome(), env = process.env, workspaces = true, movedFrom } = opts;
  const here = engineInfo(engineRoot).version;
  let result = { changed: false, from: here, to: here };
  let ulog = null;
  if (movedFrom === undefined) {
    result = updateEngine(opts);
    ulog = result.ulog;
    if (result.changed) return handOver(opts, result);
  } else {
    ulog = createUpdateLog({ log, onlySteps: POST_HANDOVER_STEPS });
  }
  const diag = diagnosePath({ engineRoot, aikHomeDir: home, env });
  const deps = refreshEngineDeps(engineRoot, log, { check, home, env, ulog });
  refreshGlobalSkills(engineRoot, log, { check, force });
  refreshGlobalRules(engineRoot, log, { check, force });
  ulog?.globalsOk('Cursor commands and rule refreshed');
  if (diag?.state === 'not-on-path') {
    if (check) log(`warning: ${describeProblem(diag, env)}`);
    else repairPath({ diag, env, log });
  }
  let exit = 0;
  if (workspaces) {
    const w = await updateWorkspaces({ log, engineRoot, home, check, force });
    if (w.failed && !check) exit = 1;
    ulog?.workspacesOk(w.failed ? `${w.failed} not brought level` : 'done');
  } else {
    log('Workspaces: skipped (--no-workspaces); `aik update` brings them level later.');
    ulog?.workspacesSkipped('--no-workspaces');
  }
  if (!deps.ok && !check && !deps.degraded) exit = 1;
  ulog?.finish();
  return { ...result, exit };
}

export { depsDoctorLine };

/**
 * The engine files were just replaced, but this process still runs the old code. Run the rest (the commands, the PATH, the workspaces)
 * with the new engine's own `bin/aik`, so one `aik update` is enough. A release that has no `aik update` (a downgrade by name) cannot be
 * handed over to: say so and stop.
 */
function handOver(opts, result) {
  const { log = console.log, engineRoot = ENGINE_ROOT, env = process.env, workspaces = true, check = false, force = false } = opts;
  const root = fs.realpathSync(engineRoot);
  if (!fs.existsSync(path.join(root, 'src', 'update.mjs'))) {
    log(`note: ${result.to} has no \`aik update\`, so the Cursor commands and the workspaces were left as they are. Run its own self-update command, or move back with \`git -C ${root} checkout v${result.from}\`.`);
    return { ...result, exit: 0 };
  }
  const args = [path.join(root, 'bin', 'aik'), 'update', '--after-move', result.from, ...(force ? ['--force'] : []), ...(check ? ['--check'] : []), ...(workspaces ? [] : ['--no-workspaces'])];
  const r = spawnSync(process.execPath, args, { stdio: 'inherit', env });
  return { ...result, exit: r.status ?? 1 };
}

function resolveTargetTag({ to, root, check }) {
  if (to !== undefined) return to;
  let tags = [];
  if (fs.existsSync(path.join(root, '.git'))) tags = listReleaseTags(root);
  if (tags.length) return tags[tags.length - 1];
  if (check) fetchTags(root, process.env);
  if (!tags.length && fs.existsSync(path.join(root, '.git'))) tags = listReleaseTags(root);
  if (!tags.length) throw new Error('No release tags found in the engine checkout.');
  return tags[tags.length - 1];
}

function engineHeadExactlyOnTag(root) {
  if (!fs.existsSync(path.join(root, '.git'))) return false;
  return git(['describe', '--tags', '--exact-match', 'HEAD'], root).status === 0;
}

export function resolveUpdateChannel({ state, to, main, release }) {
  if (main && to) throw new Error('Use only one of --main and --to.');
  if (release && to) throw new Error('Use only one of --release and --to.');
  if (main && release) throw new Error('Use only one of --main and --release.');
  if (main) return { channel: 'main', reason: '--main', migrateFromRelease: false };
  if (to) return { channel: 'release', reason: `--to ${to}`, migrateFromRelease: false };
  if (release) return { channel: 'release', reason: '--release', migrateFromRelease: false };
  if (state.channel === 'main') {
    return { channel: 'main', reason: 'saved channel in ~/.aik/update-state.json', migrateFromRelease: false };
  }
  if (state.channel === 'release') {
    return {
      channel: 'main',
      reason: 'default (main); saved channel was release',
      migrateFromRelease: true,
    };
  }
  return { channel: 'main', reason: 'default (main branch)', migrateFromRelease: false };
}

function channelLine(channel, reason) {
  return `Update channel: ${channel} (${reason}).`;
}

const RELEASE_MIGRATE_NOTICE =
  'note: this machine was following release updates; plain `aik update` now follows main. Use `aik update --release` or `aik update --to vX.Y.Z` to stay on releases.';

function updateEngine({ to, main, release, check = false, log = console.log, engineRoot = ENGINE_ROOT, home = aikHome(), env = process.env, ulog: passedLog } = {}) {
  const { ok, root, installed } = isInstalledEngine(engineRoot, home);
  if (!ok) {
    throw new Error(`This engine is at ${root}, not in the aik home (${installed}), so update will not touch it. If it is a clone you manage yourself, update it with git (git fetch --tags; git checkout vX.Y.Z), then run \`aik upgrade\` in each workspace.`);
  }
  if (to !== undefined && !ANY_TAG.test(to)) throw new Error(`--to takes a release tag like v0.4.0, not "${to}"`);

  const dirty = fs.existsSync(path.join(root, '.git')) ? git(['status', '--porcelain'], root).stdout.trim() : '';
  if (dirty) throw new Error(`The installed engine has local changes (${root}); update will not discard them. Remove or commit them, or run the installer again.`);

  const state = readUpdateState(home);
  const ulog = passedLog ?? createUpdateLog({ log });
  const { channel, reason, migrateFromRelease } = resolveUpdateChannel({ state, to, main, release });
  ulog.channel(formatChannelStepDetail(channel, reason));
  if (migrateFromRelease) ulog.channelNotice(RELEASE_MIGRATE_NOTICE);

  if (channel === 'main') {
    const r = updateEngineMain({ check, log, engineRoot: root, home, env, state, ulog });
  if (!check && !to && !release && !main) writeInstallChannel(home, { channel: 'main' });
    return { ...r, ulog };
  }
  const r = updateEngineRelease({ to, release, check, log, engineRoot: root, home, env, state, ulog });
  return { ...r, ulog };
}

function updateEngineMain({ check, log, engineRoot, home, env, ulog }) {
  const current = engineInfo(engineRoot).version;
  const before = gitHead(engineRoot);
  if (check) {
    log(`aik ${current} at ${shortSha(before)} (main channel); run without --check to pull the source clone and refresh.`);
    ulog?.syncSkipped('check only');
    ulog?.stageSkipped('check only');
    ulog?.installSkipped('check only');
    return { changed: false, from: current, to: current, available: true };
  }
  try {
    ulog?.syncOk('pulling source clone');
    const applied = applyMainChannelUpdate({ home, env, log, engineRoot });
    if (!applied.changed) {
      log(`aik is already at ${shortSha(applied.commit)} (main).`);
      ulog?.stageSkipped(`already at ${shortSha(applied.commit)}`);
      ulog?.installSkipped(`already at ${shortSha(applied.commit)}`);
      return { changed: false, from: current, to: applied.version ?? current };
    }
    const now = applied.now ?? engineInfo(path.join(home, 'engine')).version;
    log(`aik ${applied.previous ?? current} -> ${now} (${shortSha(applied.commit)} on main).`);
    ulog?.stageOk(`staged ${shortSha(applied.commit)}`);
    ulog?.installOk(`aik ${applied.previous ?? current} -> ${now}`);
    return { changed: true, from: applied.previous ?? current, to: now };
  } catch (e) {
    const head = String(e.message).split('\n')[0];
    const next = 'check git access to the engine repository and retry `aik update`';
    if (/install from local files failed/i.test(String(e.message))) {
      ulog?.stageFailed(head, next);
    } else {
      ulog?.syncFailed(head, next);
    }
    ulog?.finish();
    throw new Error(`Could not update the engine from main; the previous version (${current}) is still installed.\n${String(e.message).trim()}`);
  }
}

function updateEngineRelease({ to, release, check, log, engineRoot, home, env, state, ulog }) {
  const root = engineRoot;
  const current = engineInfo(root).version;
  if (fs.existsSync(path.join(root, '.git'))) {
    try {
      fetchTags(root, env);
    } catch (e) {
      if (check || to) throw e;
    }
  }
  let target;
  try {
    target = resolveTargetTag({ to, root, check });
  } catch (e) {
    if (!check && !to) target = undefined;
    else throw e;
  }
  if (target && check && fs.existsSync(path.join(root, '.git'))) {
    const exists = git(['rev-parse', '--verify', '--quiet', `refs/tags/${target}^{commit}`], root).status === 0;
    if (!exists) throw new Error(`No release ${target} in the engine's remote.`);
  }

  const targetVersion = target ? target.slice(1) : null;
  if (targetVersion && compareVersions(targetVersion, current) === 0) {
    const commit = gitHead(root);
    if (commit) writeInstallChannel(home, { channel: 'release', engineCommit: commit, releaseTag: target });
    log(`aik is already at ${current}.`);
    ulog?.stageSkipped(`already at ${current}`);
    ulog?.installSkipped(`already at ${current}`);
    return { changed: false, from: current, to: current };
  }
  if (targetVersion && compareVersions(targetVersion, current) < 0 && !to) {
    log(`aik is at ${current}, which is newer than the latest release (${target}); nothing to do.`);
    return { changed: false, from: current, to: current };
  }
  if (check) {
    log(`aik ${current} is installed; ${target ?? 'a newer release'} is available on the release channel. Run \`aik update --release\` or \`aik update --to ${target ?? 'vX.Y.Z'}\` to move to it.`);
    ulog?.syncSkipped('check only');
    ulog?.stageSkipped('check only');
    ulog?.installSkipped('check only');
    return { changed: false, from: current, to: targetVersion ?? current, available: true };
  }
  if (target && compareVersions(targetVersion, current) < 0) {
    log(`note: ${target} is older than the installed ${current}. A workspace already upgraded past ${targetVersion} will refuse to use it.`);
  }

  if (String(env.AIK_UPDATE_LEGACY_GIT ?? '') === '1' && target && fs.existsSync(path.join(root, '.git'))) {
    fetchTags(root, env);
    const exists = git(['rev-parse', '--verify', '--quiet', `refs/tags/${target}^{commit}`], root);
    if (exists.status !== 0) throw new Error(`No release ${target} in the engine's remote.`);
    const co = git(['checkout', '--quiet', '--detach', `refs/tags/${target}`], root);
    if (co.status !== 0) throw new Error(`git checkout of ${target} failed:\n  ${scrub(co.stderr).trim()}`);
    const now = engineInfo(root).version;
    const commit = gitHead(root);
    if (commit) writeInstallChannel(home, { channel: 'release', engineCommit: commit, releaseTag: target });
    log(`aik ${current} -> ${now}`);
    return { changed: true, from: current, to: now };
  }

  try {
  ulog?.syncOk('release fetch');
    const applied = applyReleaseUpdate({
      tag: target,
      home,
      env: { ...env, AIK_INSTALL_CHANNEL: 'release' },
      log,
      engineRoot: root,
      downloadBlocked: Boolean(state.downloadBlocked),
    });
    if (to || release) writeInstallChannel(home, { channel: 'release', releaseTag: target });
    log(`aik ${applied.previous ?? current} -> ${applied.now}`);
    ulog?.stageOk(`staged ${target ?? `v${applied.now}`}`);
    ulog?.installOk(`aik ${applied.previous ?? current} -> ${applied.now}`);
    return { changed: true, from: applied.previous ?? current, to: applied.now };
  } catch (e) {
    ulog?.stageFailed(String(e.message).split('\n')[0], 'fix git or network access, then retry `aik update --release`');
    ulog?.finish();
    throw new Error(`Could not update the engine; the previous version (${current}) is still installed.\n${String(e.message).trim()}`);
  }
}

export { RELEASE_MIGRATE_NOTICE, channelLine };