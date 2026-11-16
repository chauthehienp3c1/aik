// install.sh refusal, validation and fetch failures.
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

