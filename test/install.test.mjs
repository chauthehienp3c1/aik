// The one-time installer (install.sh), `atlas self-update`, the workspace record (`atlas list|add`) and the global /atlas skill.
// Everything runs with a throwaway HOME and a local git repository standing in for GitHub. Nothing touches the real home directory.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, tmp, write, atlas } from './helpers.mjs';
import { parse } from '../engine/scripts/lib/yaml-lite.mjs';
import { splitFrontmatter } from '../engine/scripts/lib/frontmatter.mjs';

const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const TAG = `v${PKG.version}`;
const INSTALL = path.join(ROOT, 'install.sh');
const gitc = (cwd, ...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd, encoding: 'utf8' });

/** A local git repository standing in for the GitHub one: the current engine tagged TAG, plus optional later releases. */
function makeRemote(extraVersions = []) {
  const dir = path.join(tmp('atlas-remote-'), 'team-atlas');
  fs.mkdirSync(dir, { recursive: true });
  for (const p of ['package.json', 'install.sh', 'bin', 'src', 'engine', 'global', 'workspace-template', 'docs']) {
    fs.cpSync(path.join(ROOT, p), path.join(dir, p), { recursive: true, filter: (s) => !s.includes('node_modules') });
  }
  gitc(dir, 'init', '-q', '-b', 'main');
  gitc(dir, 'add', '-A');
  gitc(dir, 'commit', '-q', '-m', 'release');
  gitc(dir, 'tag', TAG);
  for (const v of extraVersions) {
    const pj = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    pj.version = v;
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pj, null, 2) + '\n');
    gitc(dir, 'commit', '-q', '-am', `release ${v}`);
    gitc(dir, 'tag', `v${v}`);
  }
  return { dir, url: `file://${dir}` };
}

function home() {
  const h = tmp('atlas-inst-home-');
  return { h, env: { HOME: h, PATH: `${h}/.local/bin:${process.env.PATH}`, ATLAS_HOME: '', ATLAS_BIN_DIR: '', ATLAS_VERSION: '' } };
}

function install(env, args = [], shell = '/bin/bash') {
  const e = { ...process.env, ...env };
  for (const k of ['ATLAS_HOME', 'ATLAS_BIN_DIR', 'ATLAS_VERSION']) if (e[k] === '') delete e[k];
  const r = spawnSync(shell, [INSTALL, ...args], { encoding: 'utf8', env: e });
  return { status: r.status, out: r.stdout + r.stderr };
}

/** The atlas command inside a throwaway install. */
function run(h, args, extraEnv = {}) {
  return spawnSync(path.join(h, '.local', 'bin', 'atlas'), args, { encoding: 'utf8', cwd: h, env: { ...process.env, HOME: h, ATLAS_HOME: path.join(h, '.atlas'), ...extraEnv } });
}

const snapshot = (dir) => fs.readdirSync(dir, { recursive: true }).filter((f) => !f.includes('.git/') && !f.endsWith('.git')).sort().join('\n');

test('the installer pins the release it ships with', () => {
  assert.match(fs.readFileSync(INSTALL, 'utf8'), new RegExp(`DEFAULT_VERSION="${TAG.replace(/\./g, '\\.')}"`), 'install.sh DEFAULT_VERSION must equal package.json version');
  assert.ok(fs.statSync(INSTALL).mode & 0o111, 'install.sh is executable');
});

test('--dry-run says what it would do and changes nothing', () => {
  const { h, env } = home();
  const r = install({ ...env, ATLAS_REPO_URL: makeRemote().url }, ['--dry-run']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /This will, and nothing else/);
  assert.match(r.out, /does not edit your shell startup files and does not use sudo/);
  assert.equal(fs.readdirSync(h).length, 0, 'the home directory is untouched');
});

test('install: engine, command link and Cursor skill; the command works; PATH hint printed; a second run is safe', () => {
  const { h, env } = home();
  const remote = makeRemote();
  const r = install({ ...env, ATLAS_REPO_URL: remote.url, PATH: '/usr/bin:/bin:' + path.dirname(process.execPath) });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, new RegExp(`Installed atlas ${PKG.version.replace(/\./g, '\\.')}`));
  assert.match(r.out, /export PATH="[^"]*\.local\/bin:\$PATH"/, 'the one line to add to the PATH');
  assert.ok(fs.lstatSync(path.join(h, '.local/bin/atlas')).isSymbolicLink());
  assert.equal(fs.readlinkSync(path.join(h, '.local/bin/atlas')), path.join(h, '.atlas/engine/bin/atlas'));
  assert.match(fs.readFileSync(path.join(h, '.cursor/skills/atlas/SKILL.md'), 'utf8'), /atlas-global-skill/);
  assert.equal(run(h, ['--version']).stdout.trim(), PKG.version);
  for (const rc of ['.zshrc', '.bashrc', '.profile', '.bash_profile', '.zprofile']) assert.ok(!fs.existsSync(path.join(h, rc)), `${rc} must not be created`);
  const before = snapshot(h);
  const again = install({ ...env, ATLAS_REPO_URL: remote.url });
  assert.equal(again.status, 0, again.out);
  assert.match(again.out, /update the engine already at/);
  assert.equal(snapshot(h), before, 'a second run changes nothing');
});

test('install also runs under a plain POSIX sh (dash)', (t) => {
  if (!fs.existsSync('/bin/dash')) return t.skip('no dash on this machine');
  const { env } = home();
  const r = install({ ...env, ATLAS_REPO_URL: makeRemote().url }, [], '/bin/dash');
  assert.equal(r.status, 0, r.out);
});

test('install refuses, changing nothing, when an atlas that is not ours is on the PATH', () => {
  const { h, env } = home();
  const other = tmp('other-bin-');
  write(path.join(other, 'atlas'), '#!/bin/sh\necho mongodb\n');
  fs.chmodSync(path.join(other, 'atlas'), 0o755);
  const r = install({ ...env, PATH: `${other}:${env.PATH}`, ATLAS_REPO_URL: makeRemote().url });
  assert.equal(r.status, 1);
  assert.match(r.out, /not this tool is already on your PATH/);
  assert.match(r.out, new RegExp(other.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.equal(fs.readdirSync(h).length, 0);
});

test('install refuses when the command location, the engine folder or the skill folder holds something that is not ours', () => {
  const remote = makeRemote();
  let { h, env } = home();
  write(path.join(h, '.local/bin/atlas'), 'not a link');
  let r = install({ ...env, ATLAS_REPO_URL: remote.url });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /not the atlas command/);
  assert.equal(fs.readFileSync(path.join(h, '.local/bin/atlas'), 'utf8'), 'not a link');
  assert.ok(!fs.existsSync(path.join(h, '.atlas')) && !fs.existsSync(path.join(h, '.cursor')));

  ({ h, env } = home());
  write(path.join(h, '.cursor/skills/atlas/SKILL.md'), '---\nname: atlas\n---\nsomeone else\'s skill\n');
  r = install({ ...env, ATLAS_REPO_URL: remote.url });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /not the atlas skill/);
  assert.match(fs.readFileSync(path.join(h, '.cursor/skills/atlas/SKILL.md'), 'utf8'), /someone else/);
  assert.ok(!fs.existsSync(path.join(h, '.atlas')) && !fs.existsSync(path.join(h, '.local')));

  ({ h, env } = home());
  write(path.join(h, '.atlas/engine/readme.txt'), 'mine');
  r = install({ ...env, ATLAS_REPO_URL: remote.url });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /not an atlas engine/);
  assert.equal(fs.readFileSync(path.join(h, '.atlas/engine/readme.txt'), 'utf8'), 'mine');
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
    ['ATLAS_VERSION', '--upload-pack=touch x', /invalid version/],
    ['ATLAS_VERSION', 'v1/../x', /invalid version/],
    ['ATLAS_VERSION', 'v1.0.0; rm -rf', /invalid version/],
    ['ATLAS_REPO', 'a/b;touch x', /invalid ATLAS_REPO/],
    ['ATLAS_REPO', 'nope', /invalid ATLAS_REPO/],
    ['ATLAS_HOME', 'relative/dir', /absolute/],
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
  let r = install({ ...env, ATLAS_REPO_URL: remote.url });
  assert.equal(r.status, 0, r.out);
  assert.equal(run(h, ['--version']).stdout.trim(), PKG.version);
  r = install({ ...env, ATLAS_REPO_URL: remote.url }, ['--version', 'v9.9.9']);
  assert.equal(r.status, 0, r.out);
  assert.equal(run(h, ['--version']).stdout.trim(), '9.9.9');
  r = install({ ...env, ATLAS_REPO_URL: remote.url });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /is newer than v/);
  assert.equal(run(h, ['--version']).stdout.trim(), '9.9.9', 'still the newer one');
  r = install({ ...env, ATLAS_REPO_URL: remote.url, ATLAS_VERSION: 'v0.0.404' });
  assert.equal(r.status, 1);
  assert.match(r.out, /no release v0\.0\.404/);
});

test('install stops when the fetch fails, leaving nothing half-installed', () => {
  const { h, env } = home();
  const r = install({ ...env, ATLAS_REPO_URL: `file://${tmp('nothing-')}/missing` });
  assert.equal(r.status, 1);
  assert.match(r.out, /could not fetch/);
  assert.ok(!fs.existsSync(path.join(h, '.atlas', 'engine')));
  assert.ok(!fs.existsSync(path.join(h, '.local', 'bin')));
});

test('from the installed command: init a workspace, doctor it, list it, self-update, and the skill follows', () => {
  const { h, env } = home();
  const remote = makeRemote();
  assert.equal(install({ ...env, ATLAS_REPO_URL: remote.url }).status, 0);
  let r = run(h, ['init', 'fjord-atlas', '--team', 'Fjord Freight']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const ws = fs.realpathSync(path.join(h, 'fjord-atlas'));
  assert.equal(run(h, ['doctor', ws]).status, 0);
  r = run(h, ['list']);
  assert.match(r.stdout, /fjord-atlas {2}\(Fjord Freight\)/);
  assert.match(r.stdout, new RegExp(`engine ${PKG.version.replace(/\./g, '\\.')}`));
  const rec = JSON.parse(fs.readFileSync(path.join(h, '.atlas', 'workspaces.json'), 'utf8'));
  assert.deepEqual(Object.keys(rec.workspaces[0]).sort(), ['added', 'name', 'path', 'team'], 'the record holds nothing else');

  assert.match(run(h, ['self-update']).stdout, /already at/);
  // a later release appears upstream
  const pj = JSON.parse(fs.readFileSync(path.join(remote.dir, 'package.json'), 'utf8'));
  pj.version = '9.9.9';
  fs.writeFileSync(path.join(remote.dir, 'package.json'), JSON.stringify(pj, null, 2) + '\n');
  write(path.join(remote.dir, 'global/skills/atlas/SKILL.md'), fs.readFileSync(path.join(remote.dir, 'global/skills/atlas/SKILL.md'), 'utf8') + '\nA line from a later release.\n');
  gitc(remote.dir, 'commit', '-q', '-am', 'later');
  gitc(remote.dir, 'tag', 'v9.9.9');
  gitc(remote.dir, 'tag', 'v10.0.0-rc1');
  r = run(h, ['self-update', '--check']);
  assert.match(r.stdout, /v9\.9\.9 is available/, r.stdout + r.stderr);
  assert.equal(run(h, ['--version']).stdout.trim(), PKG.version, '--check changes nothing');
  r = run(h, ['self-update']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, new RegExp(`${PKG.version.replace(/\./g, '\\.')} -> 9\\.9\\.9`));
  assert.match(r.stdout, /Workspaces on this machine that are on an older engine/);
  assert.match(r.stdout, /fjord-atlas/);
  assert.equal(run(h, ['--version']).stdout.trim(), '9.9.9', 'the pre-release tag is not picked');
  assert.match(fs.readFileSync(path.join(h, '.cursor/skills/atlas/SKILL.md'), 'utf8'), /A line from a later release/);
  r = run(h, ['list']);
  assert.match(r.stdout, /older: atlas upgrade/);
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
  assert.equal(install({ ...env, ATLAS_REPO_URL: makeRemote().url }).status, 0);
  write(path.join(h, '.atlas/engine/src/extra.mjs'), '// local edit\n');
  let r = run(h, ['self-update']);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /local changes/);
  fs.rmSync(path.join(h, '.atlas/engine/src/extra.mjs'));
  r = run(h, ['self-update', '--to', '../../etc']);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /release tag like v0\.4\.0/);
  r = run(h, ['self-update', '--to', 'v0.0.404']);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /No release v0\.0\.404/);
  // this checkout is not in the atlas home: self-update leaves it alone
  r = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'atlas'), 'self-update'], { encoding: 'utf8', env: { ...process.env, HOME: h, ATLAS_HOME: path.join(h, '.atlas') } });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /not in the atlas home/);
});

test('self-update leaves a skill folder that is not ours alone', () => {
  const { h, env } = home();
  const remote = makeRemote();
  assert.equal(install({ ...env, ATLAS_REPO_URL: remote.url }).status, 0);
  fs.rmSync(path.join(h, '.cursor/skills/atlas'), { recursive: true });
  write(path.join(h, '.cursor/skills/atlas/SKILL.md'), 'someone else\n');
  const pj = JSON.parse(fs.readFileSync(path.join(remote.dir, 'package.json'), 'utf8'));
  pj.version = '9.9.9';
  fs.writeFileSync(path.join(remote.dir, 'package.json'), JSON.stringify(pj));
  gitc(remote.dir, 'commit', '-q', '-am', 'later');
  gitc(remote.dir, 'tag', 'v9.9.9');
  const r = run(h, ['self-update']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /is not the atlas skill/);
  assert.equal(fs.readFileSync(path.join(h, '.cursor/skills/atlas/SKILL.md'), 'utf8'), 'someone else\n');
});

test('atlas list and add: only what init or add recorded; a moved folder is reported, not dropped; add rejects non-workspaces', () => {
  const ah = tmp('ah-');
  const env = { ATLAS_HOME: ah };
  assert.match(atlas(['list'], { env }).stdout, /No workspaces recorded/);
  const base = tmp();
  assert.equal(atlas(['init', 'alpha-atlas', path.join(base, 'alpha'), '--team', 'Alpha'], { env }).status, 0);
  const cloned = path.join(base, 'cloned');
  fs.cpSync(path.join(base, 'alpha'), cloned, { recursive: true });
  assert.equal(atlas(['add', cloned], { env }).status, 0);
  assert.equal(atlas(['add', cloned], { env }).status, 0);
  let list = atlas(['list'], { env }).stdout;
  assert.equal((list.match(/alpha-atlas/g) ?? []).length, 2, 'added once per folder, not twice');
  fs.rmSync(cloned, { recursive: true });
  list = atlas(['list'], { env }).stdout;
  assert.match(list, /folder not found/);
  const notWs = path.join(base, 'plain');
  fs.mkdirSync(notWs);
  const r = atlas(['add', notWs], { env });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /not an atlas workspace/);
  const rec = fs.readFileSync(path.join(ah, 'workspaces.json'), 'utf8');
  assert.ok(!rec.includes(notWs));
});

test('the global /atlas skill is valid, owned by a marker, and only uses commands that exist', () => {
  const file = path.join(ROOT, 'global/skills/atlas/SKILL.md');
  const text = fs.readFileSync(file, 'utf8');
  const { data } = splitFrontmatter(text);
  assert.equal(data.name, 'atlas');
  assert.ok(data.description.length > 40 && data.description.length < 1024);
  assert.doesNotThrow(() => parse(text.split('---')[1], { numbers: false }));
  assert.match(text, /atlas-global-skill/);
  assert.ok(!/\bsudo\b/.test(text));
  const cmds = new Set([...text.matchAll(/`atlas ([a-z][a-z-]*)/g)].map((m) => m[1]));
  const known = new Set(['init', 'add', 'list', 'upgrade', 'self-update', 'doctor', 'status']);
  for (const c of cmds) assert.ok(known.has(c), `the skill mentions \`atlas ${c}\`, which is not a command`);
  // it must not shadow or duplicate a workspace skill
  assert.ok(!fs.existsSync(path.join(ROOT, 'engine/skills/atlas')));
});
