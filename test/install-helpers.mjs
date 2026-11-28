// Fixtures for the installer and `aik update` tests: a local git repository standing in for GitHub, a throwaway HOME, and the
// installed `aik` command inside it. Nothing here touches the real home directory.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, tmp, minimalPath } from './helpers.mjs';
import { writeInstallChannel } from '../src/update-state.mjs';

export const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
export const TAG = `v${PKG.version}`;
export const INSTALL = path.join(ROOT, 'install.sh');
export const MARK = '# added by aik installer';
export const gitc = (cwd, ...args) =>
  spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GIT_EDITOR: 'true', VISUAL: 'true' },
  });

/** Lightweight tag ref without invoking an editor (CI has no GIT_EDITOR). */
export function tagAtHead(dir, tag) {
  const head = gitc(dir, 'rev-parse', 'HEAD').stdout.trim();
  assert.ok(head);
  assert.equal(gitc(dir, 'update-ref', `refs/tags/${tag}`, head).status, 0);
}

// The first remote of a test process is built from the source tree; later ones are copies of it, since a copy of a git
// repository is the same repository. Each call still returns its own repository, so a test may commit to it.
let baseRemote;
function buildBaseRemote() {
  const dir = path.join(tmp('aik-remote-base-'), 'aik');
  fs.mkdirSync(dir, { recursive: true });
  for (const p of ['.gitignore', 'package.json', 'package-lock.json', 'install.sh', 'bin', 'src', 'engine', 'global', 'workspace-template', 'docs']) {
    fs.cpSync(path.join(ROOT, p), path.join(dir, p), { recursive: true, filter: (s) => !s.includes('node_modules') });
  }
  gitc(dir, 'init', '-q', '-b', 'main');
  gitc(dir, 'add', '-A');
  gitc(dir, 'commit', '-q', '-m', 'release');
  tagAtHead(dir, TAG);
  gitc(dir, 'branch', '-f', TAG);
  return dir;
}

/** A local git repository standing in for the GitHub one: the current engine tagged TAG, plus optional later releases. */
export function makeRemote(extraVersions = []) {
  baseRemote ??= buildBaseRemote();
  const dir = path.join(tmp('aik-remote-'), 'aik');
  fs.cpSync(baseRemote, dir, { recursive: true });
  for (const v of extraVersions) {
    const pj = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    pj.version = v;
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pj, null, 2) + '\n');
    gitc(dir, 'commit', '-q', '-am', `release ${v}`);
    const vt = `v${v}`;
    tagAtHead(dir, vt);
    gitc(dir, 'branch', '-f', vt);
  }
  return { dir, url: `file://${dir}` };
}

export function home() {
  const h = tmp('aik-inst-home-');
  return {
    h,
    env: {
      HOME: h,
      SHELL: '/bin/bash',
      PATH: minimalPath(),
      AIK_HOME: '',
      AIK_BIN_DIR: '',
      AIK_VERSION: '',
    },
  };
}

// A test must never link into, or edit, anything real: the candidate folders are pinned to a path that does not exist
// unless the test names its own, and the opt-out and shell of the developer's environment never leak in.
export const NO_CANDIDATES = '/nonexistent/aik-test-candidates';

/** Install the engine from a local bare remote used in tests; sets source paths so `aik update` (main) can pull new commits. */
export function installFromRemote(env, remote, args = [], shell = '/bin/bash') {
  const r = install({
    ...env,
    AIK_REPO_URL: remote.url,
    AIK_INSTALL_SOURCE: remote.dir,
    AIK_ENGINE_SOURCE: remote.dir,
    AIK_INSTALL_CHANNEL: 'main',
  }, args, shell);
  if (r.status === 0 && env.HOME) {
    try {
      writeInstallChannel(path.join(env.HOME, '.aik'), { channel: 'main', sourceDir: remote.dir });
    } catch { /* record_install_channel should have written this */ }
  }
  return r;
}

export function aikStateHome(tmpHome) {
  return path.join(tmpHome, '.aik');
}

export function install(env, args = [], shell = '/bin/bash') {
  const e = { ...process.env, AIK_BIN_CANDIDATES: NO_CANDIDATES, ...env };
  if (!Object.hasOwn(env, 'PATH')) e.PATH = minimalPath();
  delete e.AIK_NO_MODIFY_PATH;
  delete e.AIK_INSTALL_SOURCE;
  delete e.AIK_ENGINE_SOURCE;
  if (env.AIK_NO_MODIFY_PATH !== undefined) e.AIK_NO_MODIFY_PATH = env.AIK_NO_MODIFY_PATH;
  if (env.AIK_INSTALL_SOURCE !== undefined) e.AIK_INSTALL_SOURCE = env.AIK_INSTALL_SOURCE;
  if (env.AIK_ENGINE_SOURCE !== undefined) e.AIK_ENGINE_SOURCE = env.AIK_ENGINE_SOURCE;
  assert.ok(e.HOME.startsWith(os.tmpdir()) || e.HOME.startsWith('/tmp') || e.HOME.startsWith('/private'), `test HOME must be temporary: ${e.HOME}`);
  for (const k of ['AIK_HOME', 'AIK_BIN_DIR', 'AIK_VERSION']) if (e[k] === '') delete e[k];
  const r = spawnSync(shell, [INSTALL, ...args], { encoding: 'utf8', env: e });
  return { status: r.status, out: r.stdout + r.stderr };
}

/** The aik command inside a throwaway install. */
export function run(h, args, extraEnv = {}) {
  let sourceFromState;
  try {
    const st = JSON.parse(fs.readFileSync(path.join(h, '.aik/update-state.json'), 'utf8'));
    sourceFromState = st.sourceDir;
  } catch { /* fresh install */ }
  const env = {
    HOME: h,
    SHELL: '/bin/bash',
    AIK_HOME: path.join(h, '.aik'),
    AIK_UPDATE_SKIP_DOWNLOAD: '1',
    AIK_TEST: '1',
    AIK_SKIP_DEPS: '1',
    PATH: minimalPath(path.join(h, '.local', 'bin')),
    TZ: process.env.TZ,
    ...extraEnv,
  };
  delete env.AIK_NO_MODIFY_PATH;
  delete env.AIK_INSTALL_SOURCE;
  delete env.AIK_ENGINE_SOURCE;
  if (extraEnv.AIK_NO_MODIFY_PATH !== undefined) env.AIK_NO_MODIFY_PATH = extraEnv.AIK_NO_MODIFY_PATH;
  if (extraEnv.AIK_UPDATE_SKIP_DOWNLOAD !== undefined) env.AIK_UPDATE_SKIP_DOWNLOAD = extraEnv.AIK_UPDATE_SKIP_DOWNLOAD;
  if (extraEnv.AIK_ENGINE_SOURCE !== undefined) env.AIK_ENGINE_SOURCE = extraEnv.AIK_ENGINE_SOURCE;
  else if (sourceFromState) env.AIK_ENGINE_SOURCE = sourceFromState;
  if (extraEnv.AIK_INSTALL_SOURCE !== undefined) env.AIK_INSTALL_SOURCE = extraEnv.AIK_INSTALL_SOURCE;
  return spawnSync(path.join(h, '.local', 'bin', 'aik'), args, { encoding: 'utf8', cwd: h, env });
}

