// install.sh PATH and shell startup behaviour.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, tmp, write, aik, minimalPath } from './helpers.mjs';
import { parse } from '../engine/scripts/lib/yaml-lite.mjs';
import { splitFrontmatter } from '../engine/scripts/lib/frontmatter.mjs';
import { PKG, TAG, INSTALL, MARK, gitc, tagAtHead, makeRemote, home, install, run } from './install-helpers.mjs';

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
  assert.equal(verbs.length, 12);
  for (const v of verbs) assert.match(fs.readFileSync(path.join(h, `.cursor/skills/aik-${v}/SKILL.md`), 'utf8'), new RegExp(`^---\\nname: aik-${v}\\n[\\s\\S]*aik-global-skill`), v);
  assert.deepEqual(fs.readdirSync(path.join(h, '.cursor/skills')).sort(), ['aik', ...verbs.map((v) => `aik-${v}`)].sort());
  assert.match(r.out, /Cursor commands: 12 \/aik-<verb> commands/);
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

