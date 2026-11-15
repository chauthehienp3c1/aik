// The startup-file logic behind the installer's PATH step, with a throwaway HOME. fish is not installed on most
// machines, so its files are checked here as plain text.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmp, write } from './helpers.mjs';
import { applyPath, detectShell, startupFiles, mentionsDir, pathExpr, isOnPath, manualLine, MARKER } from '../src/pathsetup.mjs';

const mk = (shell, extra = {}) => { const home = tmp('aik-ps-'); return { home, env: { HOME: home, SHELL: shell, ...extra } }; };

test('detectShell maps $SHELL to a family and rejects the rest', () => {
  for (const [sh, want] of [['/bin/zsh', 'zsh'], ['/usr/local/bin/bash', 'bash'], ['/opt/homebrew/bin/fish', 'fish'], ['/bin/dash', 'posix'], ['/bin/sh', 'posix'], ['/bin/tcsh', 'unknown'], ['', 'unknown']]) {
    assert.equal(detectShell({ SHELL: sh }), want, sh);
  }
  assert.equal(detectShell({}), 'unknown');
});

test('startup files per shell: zsh .zshrc (ZDOTDIR honoured, never .zprofile), bash by platform, fish conf.d, sh .profile', () => {
  const { home } = mk('/bin/zsh');
  assert.deepEqual(startupFiles('zsh', { home }).map((f) => f.file), [path.join(home, '.zshrc')]);
  assert.deepEqual(startupFiles('zsh', { home, env: { ZDOTDIR: '/x/zd' } }).map((f) => f.file), ['/x/zd/.zshrc']);
  assert.deepEqual(startupFiles('zsh', { home, env: { ZDOTDIR: 'relative' } }).map((f) => f.file), [path.join(home, '.zshrc')]);
  assert.deepEqual(startupFiles('bash', { home, platform: 'darwin' }).map((f) => f.file), [path.join(home, '.bash_profile')]);
  write(path.join(home, '.profile'), '');
  write(path.join(home, '.bashrc'), '');
  assert.deepEqual(startupFiles('bash', { home, platform: 'darwin' }).map((f) => f.file), [path.join(home, '.profile'), path.join(home, '.bashrc')], 'macOS: the login file bash really reads, plus an existing .bashrc');
  assert.deepEqual(startupFiles('bash', { home, platform: 'linux' }).map((f) => f.file), [path.join(home, '.bashrc')], 'Linux: .bashrc; .profile is left to source it');
  write(path.join(home, '.bash_profile'), '');
  assert.deepEqual(startupFiles('bash', { home, platform: 'linux' }).map((f) => f.file), [path.join(home, '.bashrc'), path.join(home, '.bash_profile')]);
  assert.deepEqual(startupFiles('fish', { home, env: {} }).map((f) => f.file), [path.join(home, '.config/fish/conf.d/aik.fish')]);
  assert.deepEqual(startupFiles('fish', { home, env: { XDG_CONFIG_HOME: '/x/cfg' } }).map((f) => f.file), ['/x/cfg/fish/conf.d/aik.fish']);
  assert.deepEqual(startupFiles('posix', { home }).map((f) => f.file), [path.join(home, '.profile')]);
  assert.deepEqual(startupFiles('unknown', { home }), []);
});

test('applyPath: appends one marked line, creates a missing file, keeps content, adds a missing final newline, is idempotent', () => {
  const { home, env } = mk('/bin/zsh');
  const bin = path.join(home, '.local/bin');
  let r = applyPath({ binDir: bin, env });
  assert.equal(r.action, 'added');
  const rc = path.join(home, '.zshrc');
  assert.equal(fs.readFileSync(rc, 'utf8'), `${MARKER}\nexport PATH="$HOME/.local/bin:$PATH"\n`);
  assert.equal(r.reload, 'source ~/.zshrc');
  r = applyPath({ binDir: bin, env });
  assert.equal(r.action, 'already');
  assert.equal(fs.readFileSync(rc, 'utf8').split(MARKER).length, 2);

  const b = mk('/bin/zsh');
  write(path.join(b.home, '.zshrc'), 'echo hi');
  applyPath({ binDir: path.join(b.home, 'bin'), env: b.env });
  assert.equal(fs.readFileSync(path.join(b.home, '.zshrc'), 'utf8'), `echo hi\n\n${MARKER}\nexport PATH="$HOME/bin:$PATH"\n`);
});

test('applyPath respects a line the user wrote (any common spelling) and a commented-out one does not count', () => {
  for (const line of ['export PATH="$HOME/.local/bin:$PATH"', 'export PATH=~/.local/bin:$PATH', 'export PATH="${HOME}/.local/bin:$PATH"', 'PATH=$PATH:%HOME%']) {
    const { home, env } = mk('/bin/zsh');
    const abs = line.includes('%HOME%') ? line.replace('%HOME%', path.join(home, '.local/bin')) : line;
    write(path.join(home, '.zshrc'), `${abs}\n`);
    const r = applyPath({ binDir: path.join(home, '.local/bin'), env });
    assert.equal(r.action, 'already', line);
    assert.equal(fs.readFileSync(path.join(home, '.zshrc'), 'utf8'), `${abs}\n`);
  }
  const { home, env } = mk('/bin/zsh');
  write(path.join(home, '.zshrc'), '# export PATH="$HOME/.local/bin:$PATH"\n');
  assert.equal(applyPath({ binDir: path.join(home, '.local/bin'), env }).action, 'added');
});

test('applyPath: opt-out, unknown shell, unsafe folder names and a foreign aik.fish change nothing', () => {
  let { home, env } = mk('/bin/zsh', { AIK_NO_MODIFY_PATH: '1' });
  assert.equal(applyPath({ binDir: path.join(home, 'bin'), env }).action, 'skipped');
  assert.deepEqual(fs.readdirSync(home), []);
  ({ home, env } = mk('/bin/zsh', { AIK_NO_MODIFY_PATH: '0' }));
  assert.equal(applyPath({ binDir: path.join(home, 'bin'), env }).action, 'added', '0 does not opt out');
  ({ home, env } = mk('/bin/tcsh'));
  const r = applyPath({ binDir: path.join(home, 'bin'), env });
  assert.equal(r.action, 'manual');
  assert.match(r.line, /^export PATH="/);
  assert.deepEqual(fs.readdirSync(home), []);
  ({ home, env } = mk('/bin/zsh'));
  for (const bad of ['/opt/a"b', '/opt/$(touch x)', '/opt/a`b`', '/opt/a\\b', '/opt/a:b']) {
    assert.equal(pathExpr(bad, home), null, bad);
    assert.equal(applyPath({ binDir: bad, env }).action, 'manual', bad);
  }
  assert.ok(!fs.existsSync(path.join(home, '.zshrc')));
  ({ home, env } = mk('/usr/bin/fish'));
  write(path.join(home, '.config/fish/conf.d/aik.fish'), '# somebody else\n');
  assert.equal(applyPath({ binDir: path.join(home, 'bin'), env }).action, 'manual');
  assert.equal(fs.readFileSync(path.join(home, '.config/fish/conf.d/aik.fish'), 'utf8'), '# somebody else\n');
});

test('fish: a conf.d file with a guarded set -gx, idempotent, and a fish-style manual line', () => {
  const { home, env } = mk('/usr/bin/fish');
  const bin = path.join(home, '.local/bin');
  let r = applyPath({ binDir: bin, env });
  assert.equal(r.action, 'added');
  const f = path.join(home, '.config/fish/conf.d/aik.fish');
  assert.equal(fs.readFileSync(f, 'utf8'), `${MARKER}\nif not contains -- "$HOME/.local/bin" $PATH\n  set -gx PATH "$HOME/.local/bin" $PATH\nend\n`);
  assert.equal(r.reload, 'source ~/.config/fish/conf.d/aik.fish');
  assert.equal(applyPath({ binDir: bin, env }).action, 'already');
  assert.equal(manualLine(bin, env), 'fish_add_path "$HOME/.local/bin"');
});

test('bash on macOS writes the login file, on Linux .bashrc', () => {
  let { home, env } = mk('/bin/bash');
  assert.equal(applyPath({ binDir: path.join(home, '.local/bin'), env, platform: 'darwin' }).files[0].file, path.join(home, '.bash_profile'));
  ({ home, env } = mk('/bin/bash'));
  assert.equal(applyPath({ binDir: path.join(home, '.local/bin'), env, platform: 'linux' }).files[0].file, path.join(home, '.bashrc'));
});

test('isOnPath ignores empty entries and trailing slashes; mentionsDir needs a PATH line, not a comment', () => {
  assert.ok(isOnPath('/a/b', { PATH: '/x::/a/b/:/y' }));
  assert.ok(!isOnPath('/a/b', { PATH: '/a/bc:/x' }));
  assert.ok(!isOnPath('/a/b', {}));
  assert.ok(mentionsDir(`${MARKER}\n`, '/a/b', '/h'));
  assert.ok(!mentionsDir('# PATH /a/b\necho /a/b\n', '/a/b', '/h'));
});
