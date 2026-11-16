// The one-time installer (install.sh), `aik self-update`, the workspace record (`aik list|add`) and the global /aik skill.
// Everything runs with a throwaway HOME and a local git repository standing in for GitHub. Nothing touches the real home directory.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, tmp, write, aik, minimalPath } from './helpers.mjs';
import { parse } from '../engine/scripts/lib/yaml-lite.mjs';
import { splitFrontmatter } from '../engine/scripts/lib/frontmatter.mjs';

const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const TAG = `v${PKG.version}`;
const INSTALL = path.join(ROOT, 'install.sh');
const MARK = '# added by aik installer';
const gitc = (cwd, ...args) =>
  spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GIT_EDITOR: 'true', VISUAL: 'true' },
  });

/** Lightweight tag ref without invoking an editor (CI has no GIT_EDITOR). */
function tagAtHead(dir, tag) {
  const head = gitc(dir, 'rev-parse', 'HEAD').stdout.trim();
  assert.ok(head);
  assert.equal(gitc(dir, 'update-ref', `refs/tags/${tag}`, head).status, 0);
}

/** A local git repository standing in for the GitHub one: the current engine tagged TAG, plus optional later releases. */
function makeRemote(extraVersions = []) {
  const dir = path.join(tmp('aik-remote-'), 'aik');
  fs.mkdirSync(dir, { recursive: true });
  for (const p of ['package.json', 'install.sh', 'bin', 'src', 'engine', 'global', 'workspace-template', 'docs']) {
    fs.cpSync(path.join(ROOT, p), path.join(dir, p), { recursive: true, filter: (s) => !s.includes('node_modules') });
  }
  gitc(dir, 'init', '-q', '-b', 'main');
  gitc(dir, 'add', '-A');
  gitc(dir, 'commit', '-q', '-m', 'release');
  tagAtHead(dir, TAG);
  gitc(dir, 'branch', '-f', TAG);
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

function home() {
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
const NO_CANDIDATES = '/nonexistent/aik-test-candidates';

function install(env, args = [], shell = '/bin/bash') {
  const e = { ...process.env, AIK_BIN_CANDIDATES: NO_CANDIDATES, ...env };
  if (!Object.hasOwn(env, 'PATH')) e.PATH = minimalPath();
  delete e.AIK_NO_MODIFY_PATH;
  if (env.AIK_NO_MODIFY_PATH !== undefined) e.AIK_NO_MODIFY_PATH = env.AIK_NO_MODIFY_PATH;
  assert.ok(e.HOME.startsWith(os.tmpdir()) || e.HOME.startsWith('/tmp') || e.HOME.startsWith('/private'), `test HOME must be temporary: ${e.HOME}`);
  for (const k of ['AIK_HOME', 'AIK_BIN_DIR', 'AIK_VERSION']) if (e[k] === '') delete e[k];
  const r = spawnSync(shell, [INSTALL, ...args], { encoding: 'utf8', env: e });
  return { status: r.status, out: r.stdout + r.stderr };
}

/** The aik command inside a throwaway install. */
function run(h, args, extraEnv = {}) {
  const env = { ...process.env, HOME: h, SHELL: '/bin/bash', AIK_HOME: path.join(h, '.aik'), ...extraEnv };
  delete env.AIK_NO_MODIFY_PATH;
  if (extraEnv.AIK_NO_MODIFY_PATH !== undefined) env.AIK_NO_MODIFY_PATH = extraEnv.AIK_NO_MODIFY_PATH;
  return spawnSync(path.join(h, '.local', 'bin', 'aik'), args, { encoding: 'utf8', cwd: h, env });
}

const snapshot = (dir) => fs.readdirSync(dir, { recursive: true }).filter((f) => !f.includes('.git/') && !f.endsWith('.git')).sort().join('\n');

test('the installer pins the release it ships with', () => {
  assert.match(fs.readFileSync(INSTALL, 'utf8'), new RegExp(`DEFAULT_VERSION="${TAG.replace(/\./g, '\\.')}"`), 'install.sh DEFAULT_VERSION must equal package.json version');
  assert.ok(fs.statSync(INSTALL).mode & 0o111, 'install.sh is executable');
});

test('--dry-run says what it would do and changes nothing', () => {
  const { h, env } = home();
  const r = install({ ...env, AIK_REPO_URL: makeRemote().url, PATH: minimalPath(path.join(h, '.local', 'bin')) }, ['--dry-run']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /This will, and nothing else/);
  assert.match(r.out, /one Cursor command per verb .*\/aik-<verb>\/SKILL\.md/);
  assert.match(r.out, /already on your PATH, so no shell startup file is edited\. Nothing uses sudo/);
  assert.equal(fs.readdirSync(h).length, 0, 'the home directory is untouched');
});

test('install: engine, command link and Cursor skill; the command works; with no folder on PATH it adds a marked PATH line once, says one command, and a second run is safe', () => {
  const { h, env } = home();
  const remote = makeRemote();
  const r = install({ ...env, AIK_REPO_URL: remote.url, PATH: '/usr/bin:/bin:' + path.dirname(process.execPath) });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, new RegExp(`Installed aik ${PKG.version.replace(/\./g, '\\.')}`));
  assert.ok(fs.lstatSync(path.join(h, '.local/bin/aik')).isSymbolicLink());
  assert.equal(fs.readlinkSync(path.join(h, '.local/bin/aik')), path.join(h, '.aik/engine/bin/aik'));
  assert.match(fs.readFileSync(path.join(h, '.cursor/skills/aik/SKILL.md'), 'utf8'), /aik-global-skill/);
  // one thin router per verb next to it, so /aik-<verb> works from any folder
  const verbs = fs.readdirSync(path.join(ROOT, 'engine/skills')).map((n) => n.replace(/^aik-/, '')).sort();
  assert.equal(verbs.length, 11);
  for (const v of verbs) assert.match(fs.readFileSync(path.join(h, `.cursor/skills/aik-${v}/SKILL.md`), 'utf8'), new RegExp(`^---\\nname: aik-${v}\\n[\\s\\S]*aik-global-skill`), v);
  assert.deepEqual(fs.readdirSync(path.join(h, '.cursor/skills')).sort(), ['aik', ...verbs.map((v) => `aik-${v}`)].sort());
  assert.match(r.out, /Cursor commands: 11 \/aik-<verb> commands/);
  assert.equal(run(h, ['--version']).stdout.trim(), PKG.version);
  const rc = path.join(h, process.platform === 'darwin' ? '.bash_profile' : '.bashrc');
  const text = fs.readFileSync(rc, 'utf8');
  assert.equal(text, `${MARK}\nexport PATH="$HOME/.local/bin:$PATH"\n`);
  assert.match(r.out, new RegExp(`run this one command:\\n\\n  source ~/${path.basename(rc)}\\n`));
  assert.match(r.out, /A new terminal finds aik by itself/);
  assert.ok(!/aik is ready/.test(r.out), 'not "ready" while this terminal cannot find it');
  assert.ok(!fs.existsSync(path.join(h, '.zshrc')), 'only the files of the user\'s shell');
  const before = snapshot(h);
  const again = install({ ...env, AIK_REPO_URL: remote.url, PATH: '/usr/bin:/bin:' + path.dirname(process.execPath) });
  assert.equal(again.status, 0, again.out);
  assert.match(again.out, /update the engine already at/);
  assert.match(again.out, /already puts .* on your PATH/);
  assert.equal(snapshot(h), before, 'a second run changes nothing');
  assert.equal(fs.readFileSync(rc, 'utf8'), text, 'the line is not duplicated');
});

test('install links into the first folder that is already on PATH and writable: ready at once, no startup file touched', () => {
  const { h, env } = home();
  const [skipped, readonly, good, later] = ['skipped', 'readonly', 'good', 'later'].map((n) => { const d = path.join(tmp('aik-cand-'), n); fs.mkdirSync(d, { recursive: true }); return d; });
  fs.chmodSync(readonly, 0o555);
  const base = '/usr/bin:/bin:' + path.dirname(process.execPath);
  // skipped: not on PATH; readonly: on PATH but not writable (no sudo); good: the one; later: also qualifies but comes after
  const r = install({ ...env, AIK_REPO_URL: makeRemote().url, PATH: `${readonly}:${good}:${later}:${base}`, AIK_BIN_CANDIDATES: `relative/dir:${skipped}:${readonly}:${good}:${later}` });
  fs.chmodSync(readonly, 0o755);
  assert.equal(r.status, 0, r.out);
  if (process.getuid && process.getuid() !== 0) assert.ok(!fs.existsSync(path.join(readonly, 'aik')), 'a folder you cannot write to is skipped');
  assert.ok(!fs.existsSync(path.join(skipped, 'aik')), 'a folder that is not on PATH is skipped');
  assert.ok(!fs.existsSync(path.join(later, 'aik')));
  assert.equal(fs.readlinkSync(path.join(good, 'aik')), path.join(h, '.aik/engine/bin/aik'));
  assert.match(r.out, /aik is ready\. Try: aik --version/);
  assert.ok(!fs.existsSync(path.join(h, '.local')), '~/.local/bin is not created');
  for (const f of ['.bashrc', '.bash_profile', '.profile', '.zshrc']) assert.ok(!fs.existsSync(path.join(h, f)), `${f} must not be created`);
  const shim = spawnSync(path.join(good, 'aik'), ['--version'], { encoding: 'utf8', env: { ...process.env, HOME: h } });
  assert.equal(shim.stdout.trim(), PKG.version);
});

test('install under zsh edits ~/.zshrc only, once, keeps an existing line the user wrote, and a new zsh finds aik', (t) => {
  if (!fs.existsSync('/bin/zsh')) return t.skip('no zsh on this machine');
  const base = '/usr/bin:/bin:' + path.dirname(process.execPath);
  let { h, env } = home();
  write(path.join(h, '.zshrc'), '# mine\nalias ll="ls -l"');
  const remote = makeRemote();
  let r = install({ ...env, SHELL: '/bin/zsh', AIK_REPO_URL: remote.url, PATH: base });
  assert.equal(r.status, 0, r.out);
  assert.equal(fs.readFileSync(path.join(h, '.zshrc'), 'utf8'), `# mine\nalias ll="ls -l"\n\n${MARK}\nexport PATH="$HOME/.local/bin:$PATH"\n`);
  assert.match(r.out, /run this one command:\n\n  source ~\/\.zshrc\n/);
  assert.ok(!fs.existsSync(path.join(h, '.zprofile')) && !fs.existsSync(path.join(h, '.bash_profile')));
  const fresh = spawnSync('/bin/zsh', ['-ilc', 'command -v aik'], { encoding: 'utf8', env: { HOME: h, PATH: base, TERM: 'dumb' }, stdio: ['ignore', 'pipe', 'ignore'] });
  assert.equal(fs.realpathSync(fresh.stdout.trim().split('\n').pop()), fs.realpathSync(path.join(h, '.aik/engine/bin/aik')), 'a new zsh finds the command');

  // a line the user already wrote is respected: nothing added, and the person is told to reload it
  ({ h, env } = home());
  write(path.join(h, '.zshrc'), 'export PATH="$HOME/.local/bin:$PATH"\n');
  r = install({ ...env, SHELL: '/bin/zsh', AIK_REPO_URL: remote.url, PATH: base });
  assert.equal(r.status, 0, r.out);
  assert.equal(fs.readFileSync(path.join(h, '.zshrc'), 'utf8'), 'export PATH="$HOME/.local/bin:$PATH"\n');
  assert.match(r.out, /already puts .*\.local\/bin on your PATH/);
  assert.match(r.out, /source ~\/\.zshrc/);
});

test('AIK_NO_MODIFY_PATH=1: no startup file is touched, the line to add is printed', () => {
  const { h, env } = home();
  const r = install({ ...env, SHELL: '/bin/zsh', AIK_NO_MODIFY_PATH: '1', AIK_REPO_URL: makeRemote().url, PATH: '/usr/bin:/bin:' + path.dirname(process.execPath) });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /AIK_NO_MODIFY_PATH is set, so no startup file was edited/);
  assert.match(r.out, /\n  export PATH="[^"]*\.local\/bin:\$PATH"\n/);
  for (const f of ['.zshrc', '.zprofile', '.bashrc', '.bash_profile', '.profile']) assert.ok(!fs.existsSync(path.join(h, f)), `${f} must not be created`);
  assert.equal(run(h, ['--version']).stdout.trim(), PKG.version, 'the command itself still works');
  // 0 and empty mean "edit"
  const other = home();
  const r0 = install({ ...other.env, AIK_NO_MODIFY_PATH: '0', AIK_REPO_URL: makeRemote().url, PATH: '/usr/bin:/bin:' + path.dirname(process.execPath) });
  assert.equal(r0.status, 0, r0.out);
  assert.ok(fs.existsSync(path.join(other.h, process.platform === 'darwin' ? '.bash_profile' : '.bashrc')));
});

test('an unrecognised shell is not edited for: the line to add is printed', () => {
  const { h, env } = home();
  const r = install({ ...env, SHELL: '/usr/bin/tcsh', AIK_REPO_URL: makeRemote().url, PATH: '/usr/bin:/bin:' + path.dirname(process.execPath) });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /do not know how to edit the startup file of your shell \(tcsh\)/);
  assert.match(r.out, /\n  export PATH="/);
  assert.deepEqual(fs.readdirSync(h).sort(), ['.aik', '.cursor', '.local']);
});

test('re-running moves the command from an old ~/.local/bin link to a folder on PATH and removes the stale link', () => {
  const { h, env } = home();
  const remote = makeRemote();
  const base = '/usr/bin:/bin:' + path.dirname(process.execPath);
  assert.equal(install({ ...env, AIK_REPO_URL: remote.url, PATH: base }).status, 0);
  const rc = path.join(h, process.platform === 'darwin' ? '.bash_profile' : '.bashrc');
  const rcBefore = fs.readFileSync(rc, 'utf8');
  const good = path.join(tmp('aik-cand-'), 'bin');
  fs.mkdirSync(good);
  const r = install({ ...env, AIK_REPO_URL: remote.url, PATH: `${good}:${base}`, AIK_BIN_CANDIDATES: good });
  assert.equal(r.status, 0, r.out);
  assert.ok(fs.lstatSync(path.join(good, 'aik')).isSymbolicLink());
  assert.throws(() => fs.lstatSync(path.join(h, '.local/bin/aik')), { code: 'ENOENT' }, 'the stale link is gone');
  assert.match(r.out, /removed the older link/);
  assert.match(r.out, /aik is ready/);
  assert.equal(fs.readFileSync(rc, 'utf8'), rcBefore, 'the startup file is left as it was');
});

test('AIK_BIN_DIR is used as given, even when another folder on PATH would qualify', () => {
  const { h, env } = home();
  const good = path.join(tmp('aik-cand-'), 'bin');
  fs.mkdirSync(good);
  const mine = path.join(h, 'mybin');
  const r = install({ ...env, AIK_REPO_URL: makeRemote().url, AIK_BIN_DIR: mine, PATH: `${mine}:${good}:/usr/bin:/bin:${path.dirname(process.execPath)}`, AIK_BIN_CANDIDATES: good });
  assert.equal(r.status, 0, r.out);
  assert.ok(fs.lstatSync(path.join(mine, 'aik')).isSymbolicLink());
  assert.ok(!fs.existsSync(path.join(good, 'aik')));
});

test('install also runs under a plain POSIX sh (dash)', (t) => {
  if (!fs.existsSync('/bin/dash')) return t.skip('no dash on this machine');
  const { env } = home();
  const r = install({ ...env, AIK_REPO_URL: makeRemote().url }, [], '/bin/dash');
  assert.equal(r.status, 0, r.out);
});

test('install refuses, changing nothing, when an aik that is not ours is on the PATH', () => {
  const { h, env } = home();
  const other = tmp('other-bin-');
  write(path.join(other, 'aik'), '#!/bin/sh\necho mongodb\n');
  fs.chmodSync(path.join(other, 'aik'), 0o755);
  const r = install({ ...env, PATH: `${other}:${env.PATH}`, AIK_REPO_URL: makeRemote().url });
  assert.equal(r.status, 1);
  assert.match(r.out, /not this tool is already on your PATH/);
  assert.match(r.out, new RegExp(other.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.equal(fs.readdirSync(h).length, 0);
});

test('install refuses when the command location, the engine folder or the skill folder holds something that is not ours', () => {
  const remote = makeRemote();
  let { h, env } = home();
  write(path.join(h, '.local/bin/aik'), 'not a link');
  let r = install({ ...env, AIK_REPO_URL: remote.url, PATH: '/usr/bin:/bin:' + path.dirname(process.execPath) });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /not the aik command/);
  assert.equal(fs.readFileSync(path.join(h, '.local/bin/aik'), 'utf8'), 'not a link');
  assert.ok(!fs.existsSync(path.join(h, '.aik')) && !fs.existsSync(path.join(h, '.cursor')));

  ({ h, env } = home());
  write(path.join(h, '.cursor/skills/aik/SKILL.md'), '---\nname: aik\n---\nsomeone else\'s skill\n');
  r = install({ ...env, AIK_REPO_URL: remote.url });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /not the aik skill/);
  assert.match(fs.readFileSync(path.join(h, '.cursor/skills/aik/SKILL.md'), 'utf8'), /someone else/);
  assert.ok(!fs.existsSync(path.join(h, '.aik')) && !fs.existsSync(path.join(h, '.local')));

  ({ h, env } = home());
  write(path.join(h, '.aik/engine/readme.txt'), 'mine');
  r = install({ ...env, AIK_REPO_URL: remote.url });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /not an aik engine/);
  assert.equal(fs.readFileSync(path.join(h, '.aik/engine/readme.txt'), 'utf8'), 'mine');
  assert.ok(!fs.existsSync(path.join(h, '.local')));
});

test('install says what is missing: git, then Node; and names native Windows as not covered', () => {
  const { env } = home();
  const bin = tmp('tools-');
  const link = (name) => {
    const r = spawnSync('sh', ['-c', `command -v ${name}`], { encoding: 'utf8' });
    fs.symlinkSync(r.stdout.trim(), path.join(bin, name));
  };
  for (const n of ['uname', 'grep']) link(n);
  let r = install({ ...env, PATH: bin });
  assert.equal(r.status, 1);
  assert.match(r.out, /git is not installed/);
  link('git');
  r = install({ ...env, PATH: bin });
  assert.equal(r.status, 1);
  assert.match(r.out, /Node\.js is not installed/);
  const src = fs.readFileSync(INSTALL, 'utf8');
  assert.match(src, /does not cover native Windows/);
});

test('install validates what comes from outside before using it', () => {
  const { h, env } = home();
  for (const [k, v, msg] of [
    ['AIK_VERSION', '--upload-pack=touch x', /invalid version/],
    ['AIK_VERSION', 'v1/../x', /invalid version/],
    ['AIK_VERSION', 'v1.0.0; rm -rf', /invalid version/],
    ['AIK_REPO', 'a/b;touch x', /invalid AIK_REPO/],
    ['AIK_REPO', 'nope', /invalid AIK_REPO/],
    ['AIK_HOME', 'relative/dir', /absolute/],
  ]) {
    const r = install({ ...env, [k]: v });
    assert.equal(r.status, 1, `${k}=${v}: ${r.out}`);
    assert.match(r.out, msg);
  }
  assert.equal(fs.readdirSync(h).length, 0);
});

test('install pins a release, takes another when asked, and does not step back from a newer one by itself', () => {
  const { h, env } = home();
  const remote = makeRemote(['9.9.9']);
  let r = install({ ...env, AIK_REPO_URL: remote.url });
  assert.equal(r.status, 0, r.out);
  assert.equal(run(h, ['--version']).stdout.trim(), PKG.version);
  r = install({ ...env, AIK_REPO_URL: remote.url }, ['--version', 'v9.9.9']);
  assert.equal(r.status, 0, r.out);
  assert.equal(run(h, ['--version']).stdout.trim(), '9.9.9');
  r = install({ ...env, AIK_REPO_URL: remote.url });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /is newer than v/);
  assert.equal(run(h, ['--version']).stdout.trim(), '9.9.9', 'still the newer one');
  r = install({ ...env, AIK_REPO_URL: remote.url, AIK_VERSION: 'v0.0.404' });
  assert.equal(r.status, 1);
  assert.match(r.out, /no release v0\.0\.404/);
});

test('install stops when the fetch fails, leaving nothing half-installed', () => {
  const { h, env } = home();
  const r = install({ ...env, AIK_REPO_URL: `file://${tmp('nothing-')}/missing` });
  assert.equal(r.status, 1);
  assert.match(r.out, /could not fetch/);
  assert.ok(!fs.existsSync(path.join(h, '.aik', 'engine')));
  assert.ok(!fs.existsSync(path.join(h, '.local', 'bin')));
});

test('from the installed command: init a workspace, doctor it, list it, self-update, and the skill follows', () => {
  const { h, env } = home();
  const remote = makeRemote();
  assert.equal(install({ ...env, AIK_REPO_URL: remote.url }).status, 0);
  const wsDir = path.join(h, 'fjord-aik');
  let r = run(h, ['init', 'fjord-aik', wsDir, '--team', 'Fjord Freight']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const ws = fs.realpathSync(wsDir);
  assert.equal(run(h, ['doctor', ws]).status, 0);
  r = run(h, ['list']);
  assert.match(r.stdout, /fjord-aik {2}\(Fjord Freight\)/);
  assert.match(r.stdout, new RegExp(`engine ${PKG.version.replace(/\./g, '\\.')}`));
  const rec = JSON.parse(fs.readFileSync(path.join(h, '.aik', 'workspaces.json'), 'utf8'));
  assert.deepEqual(Object.keys(rec.workspaces[0]).sort(), ['added', 'name', 'path', 'team'], 'the record holds nothing else');

  assert.match(run(h, ['self-update']).stdout, /already at/);
  // a later release appears upstream
  const pj = JSON.parse(fs.readFileSync(path.join(remote.dir, 'package.json'), 'utf8'));
  pj.version = '9.9.9';
  fs.writeFileSync(path.join(remote.dir, 'package.json'), JSON.stringify(pj, null, 2) + '\n');
  write(path.join(remote.dir, 'global/skills/aik/SKILL.md'), fs.readFileSync(path.join(remote.dir, 'global/skills/aik/SKILL.md'), 'utf8') + '\nA line from a later release.\n');
  gitc(remote.dir, 'commit', '-q', '-am', 'later');
  tagAtHead(remote.dir, 'v9.9.9');
  tagAtHead(remote.dir, 'v10.0.0-rc1');
  r = run(h, ['self-update', '--check']);
  assert.match(r.stdout, /v9\.9\.9 is available/, r.stdout + r.stderr);
  assert.equal(run(h, ['--version']).stdout.trim(), PKG.version, '--check changes nothing');
  r = run(h, ['self-update']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, new RegExp(`${PKG.version.replace(/\./g, '\\.')} -> 9\\.9\\.9`));
  assert.match(r.stdout, /Workspaces on this machine that are on an older engine/);
  assert.match(r.stdout, /fjord-aik/);
  assert.equal(run(h, ['--version']).stdout.trim(), '9.9.9', 'the pre-release tag is not picked');
  assert.match(fs.readFileSync(path.join(h, '.cursor/skills/aik/SKILL.md'), 'utf8'), /A line from a later release/);
  r = run(h, ['list']);
  assert.match(r.stdout, /older: aik upgrade/);
  // upgrade then works from the installed engine, as it does from any checkout
  r = run(h, ['upgrade', ws]);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /engine checkout is at tag v/);
  // downgrade only when asked for by name; workspace then refuses it, as documented
  r = run(h, ['self-update', '--to', TAG]);
  assert.match(r.stdout, /older than the installed/);
  assert.equal(run(h, ['--version']).stdout.trim(), PKG.version);
  assert.notEqual(run(h, ['upgrade', ws]).status, 0);
});

test('self-update refuses local changes, odd arguments and an engine it does not manage', () => {
  const { h, env } = home();
  assert.equal(install({ ...env, AIK_REPO_URL: makeRemote().url }).status, 0);
  write(path.join(h, '.aik/engine/src/extra.mjs'), '// local edit\n');
  let r = run(h, ['self-update']);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /local changes/);
  fs.rmSync(path.join(h, '.aik/engine/src/extra.mjs'));
  r = run(h, ['self-update', '--to', '../../etc']);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /release tag like v0\.4\.0/);
  r = run(h, ['self-update', '--to', 'v0.0.404']);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /No release v0\.0\.404/);
  // this checkout is not in the aik home: self-update leaves it alone
  r = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'aik'), 'self-update'], { encoding: 'utf8', env: { ...process.env, HOME: h, AIK_HOME: path.join(h, '.aik') } });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /not in the aik home/);
});

test('self-update leaves a skill folder that is not ours alone', () => {
  const { h, env } = home();
  const remote = makeRemote();
  assert.equal(install({ ...env, AIK_REPO_URL: remote.url }).status, 0);
  fs.rmSync(path.join(h, '.cursor/skills/aik'), { recursive: true });
  write(path.join(h, '.cursor/skills/aik/SKILL.md'), 'someone else\n');
  const pj = JSON.parse(fs.readFileSync(path.join(remote.dir, 'package.json'), 'utf8'));
  pj.version = '9.9.9';
  fs.writeFileSync(path.join(remote.dir, 'package.json'), JSON.stringify(pj));
  gitc(remote.dir, 'commit', '-q', '-am', 'later');
  tagAtHead(remote.dir, 'v9.9.9');
  const r = run(h, ['self-update']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /is not the aik skill/);
  assert.equal(fs.readFileSync(path.join(h, '.cursor/skills/aik/SKILL.md'), 'utf8'), 'someone else\n');
});

test('the installer leaves a /aik-<verb> folder that is not ours alone and says so; the rest is installed', () => {
  const { h, env } = home();
  write(path.join(h, '.cursor/skills/aik-ask/SKILL.md'), '---\nname: aik-ask\n---\nsomeone else\'s\n');
  write(path.join(h, '.cursor/skills/my-skill/SKILL.md'), 'unrelated\n');
  const r = install({ ...env, AIK_REPO_URL: makeRemote().url });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /note: .*aik-ask exists and is not an aik skill, so it was left alone \(\/aik-ask will not be available\)/);
  assert.equal(fs.readFileSync(path.join(h, '.cursor/skills/aik-ask/SKILL.md'), 'utf8'), '---\nname: aik-ask\n---\nsomeone else\'s\n');
  assert.equal(fs.readFileSync(path.join(h, '.cursor/skills/my-skill/SKILL.md'), 'utf8'), 'unrelated\n');
  assert.ok(fs.existsSync(path.join(h, '.cursor/skills/aik-onboard/SKILL.md')));
  assert.match(r.out, /Cursor commands: 10 \/aik-<verb> commands/);
});

test('self-update installs and refreshes the twelve global skills, removes only its own, and a second run restores routers a machine from an older engine never got', () => {
  const { h, env } = home();
  const remote = makeRemote();
  assert.equal(install({ ...env, AIK_REPO_URL: remote.url }).status, 0);
  const dir = path.join(h, '.cursor/skills');
  const own = fs.readdirSync(dir).sort();
  assert.equal(own.length, 12);
  // an older machine: no routers yet, a router of ours for a verb that no longer exists, and other people's folders
  for (const n of own.filter((x) => x !== 'aik')) fs.rmSync(path.join(dir, n), { recursive: true });
  write(path.join(dir, 'aik-ghost/SKILL.md'), '<!-- aik-global-skill: installed by aik -->\nold router\n');
  write(path.join(dir, 'aik-notours/SKILL.md'), 'someone else\n');
  write(path.join(dir, 'my-skill/SKILL.md'), 'unrelated\n');
  let r = run(h, ['self-update', '--check']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!fs.existsSync(path.join(dir, 'aik-ask')), '--check writes nothing');
  r = run(h, ['self-update']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /already at/);
  assert.match(r.stdout, /Cursor commands \(\/aik and \/aik-<verb>, from any folder\): installed: \/aik-ask .*removed: \/aik-ghost; 1 already current/);
  assert.deepEqual(fs.readdirSync(dir).sort(), [...own, 'aik-notours', 'my-skill'].sort());
  assert.equal(fs.readFileSync(path.join(dir, 'aik-notours/SKILL.md'), 'utf8'), 'someone else\n');
  assert.equal(fs.readFileSync(path.join(dir, 'my-skill/SKILL.md'), 'utf8'), 'unrelated\n');
  // a later release refreshes a router whose template changed
  const tpl = path.join(remote.dir, 'global/router.template.md');
  write(tpl, fs.readFileSync(tpl, 'utf8') + '\nA line from a later release.\n');
  const pj = JSON.parse(fs.readFileSync(path.join(remote.dir, 'package.json'), 'utf8'));
  pj.version = '9.9.9';
  fs.writeFileSync(path.join(remote.dir, 'package.json'), JSON.stringify(pj, null, 2) + '\n');
  gitc(remote.dir, 'commit', '-q', '-am', 'later');
  tagAtHead(remote.dir, 'v9.9.9');
  r = run(h, ['self-update']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /updated: \/aik-ask/);
  assert.match(fs.readFileSync(path.join(dir, 'aik-verify/SKILL.md'), 'utf8'), /A line from a later release/);
  // doctor on the installed engine reports them present
  const wsDir = path.join(h, 'fjord-aik');
  assert.equal(run(h, ['init', 'fjord-aik', wsDir, '--team', 'Fjord']).status, 0);
  assert.match(run(h, ['doctor', wsDir, '--skip-tools']).stdout, /ok {4}the global Cursor commands are installed \(\/aik and 11 \/aik-<verb> routers\)/);
  fs.rmSync(path.join(dir, 'aik-own'), { recursive: true });
  assert.match(run(h, ['doctor', wsDir, '--skip-tools']).stdout, /warn {2}the global Cursor commands are not installed for: \/aik-own\. Run `aik self-update`/);
});

test('aik list and add: only what init or add recorded; a moved folder is reported, not dropped; add rejects non-workspaces', () => {
  const ah = tmp('ah-');
  const env = { AIK_HOME: ah };
  assert.match(aik(['list'], { env }).stdout, /No workspaces recorded/);
  const base = tmp();
  assert.equal(aik(['init', 'alpha-aik', path.join(base, 'alpha'), '--team', 'Alpha'], { env }).status, 0);
  const cloned = path.join(base, 'cloned');
  fs.cpSync(path.join(base, 'alpha'), cloned, { recursive: true });
  assert.equal(aik(['add', cloned], { env }).status, 0);
  assert.equal(aik(['add', cloned], { env }).status, 0);
  let list = aik(['list'], { env }).stdout;
  assert.equal((list.match(/alpha-aik/g) ?? []).length, 2, 'added once per folder, not twice');
  fs.rmSync(cloned, { recursive: true });
  list = aik(['list'], { env }).stdout;
  assert.match(list, /folder not found/);
  const notWs = path.join(base, 'plain');
  fs.mkdirSync(notWs);
  fs.writeFileSync(path.join(notWs, 'app.txt'), 'not starter-only\n');
  const r = aik(['add', notWs], { env });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /not an aik workspace/);
  const rec = fs.readFileSync(path.join(ah, 'workspaces.json'), 'utf8');
  assert.ok(!rec.includes(notWs));
});

test('the global /aik skill is valid, owned by a marker, and only uses commands that exist', () => {
  const file = path.join(ROOT, 'global/skills/aik/SKILL.md');
  const text = fs.readFileSync(file, 'utf8');
  const { data } = splitFrontmatter(text);
  assert.equal(data.name, 'aik');
  assert.ok(data.description.length > 40 && data.description.length < 1024);
  assert.doesNotThrow(() => parse(text.split('---')[1], { numbers: false }));
  assert.match(text, /aik-global-skill/);
  assert.ok(!/\bsudo\b/.test(text));
  const cmds = new Set([...text.matchAll(/`aik ([a-z][a-z-]*)/g)].map((m) => m[1]));
  const known = new Set(['init', 'add', 'list', 'upgrade', 'self-update', 'doctor', 'status', 'resolve', 'use']);
  for (const c of cmds) assert.ok(known.has(c), `the skill mentions \`aik ${c}\`, which is not a command`);
  // it must not shadow or duplicate a workspace skill
  assert.ok(!fs.existsSync(path.join(ROOT, 'engine/skills/aik')));
});

test('self-update --check reports, and self-update repairs, an installed command that is not on PATH; opt-out only reports', () => {
  const { h, env } = home();
  const base = '/usr/bin:/bin:' + path.dirname(process.execPath);
  assert.equal(install({ ...env, AIK_NO_MODIFY_PATH: '1', AIK_REPO_URL: makeRemote().url, PATH: base }).status, 0);
  assert.ok(!fs.existsSync(path.join(h, '.zshrc')));
  const outside = { PATH: base, SHELL: '/bin/zsh' };
  let r = run(h, ['self-update', '--check'], outside);
  assert.match(r.stdout, /warning: .*is not on your PATH.*command not found: aik/, r.stdout + r.stderr);
  assert.ok(!fs.existsSync(path.join(h, '.zshrc')), '--check edits nothing');
  r = run(h, ['self-update'], { ...outside, AIK_NO_MODIFY_PATH: '1' });
  assert.match(r.stdout, /AIK_NO_MODIFY_PATH is set, so no startup file was edited/);
  assert.ok(!fs.existsSync(path.join(h, '.zshrc')));
  r = run(h, ['self-update'], outside);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Added .*\.local\/bin to your PATH in ~\/\.zshrc/);
  assert.match(r.stdout, /For this terminal, run: source ~\/\.zshrc/);
  assert.equal(fs.readFileSync(path.join(h, '.zshrc'), 'utf8'), `${MARK}\nexport PATH="$HOME/.local/bin:$PATH"\n`);
  r = run(h, ['self-update'], outside);
  assert.match(r.stdout, /already puts/);
  assert.equal(fs.readFileSync(path.join(h, '.zshrc'), 'utf8').split(MARK).length, 2, 'one marked line, not two');
  // on PATH: silent
  r = run(h, ['self-update'], { PATH: `${h}/.local/bin:${base}`, SHELL: '/bin/zsh' });
  assert.ok(!/PATH/.test(r.stdout), r.stdout);
});

test('aik doctor warns, with the fix, when the installed command is not on PATH, and says ok when it is', () => {
  const { h, env } = home();
  assert.equal(install({ ...env, AIK_REPO_URL: makeRemote().url }).status, 0);
  const wsDir2 = path.join(h, 'fjord-aik');
  assert.equal(run(h, ['init', 'fjord-aik', wsDir2, '--team', 'Fjord Freight']).status, 0);
  const ws = wsDir2;
  let r = run(h, ['doctor', ws], { PATH: minimalPath(), SHELL: '/bin/zsh' });
  assert.equal(r.status, 0, 'a PATH warning is not a failure: ' + r.stdout);
  assert.match(r.stdout, /warn {2}.*\.local\/bin\/aik exists but .*\.local\/bin is not on your PATH.*self-update.*export PATH="\$HOME\/\.local\/bin:\$PATH"/);
  r = run(h, ['doctor', ws], { PATH: `${h}/.local/bin:${minimalPath()}` });
  assert.match(r.stdout, /ok {4}the aik command is on your PATH/);
  // an engine that is not the installed one (a clone run by hand) says nothing about PATH
  r = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'aik'), 'doctor', ws], { encoding: 'utf8', env: { ...process.env, HOME: h, AIK_HOME: path.join(h, '.aik') } });
  assert.ok(!/your PATH/.test(r.stdout), r.stdout);
});
