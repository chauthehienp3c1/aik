import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { tmp, aik, readFile, TEST_AIK_HOME, write } from './helpers.mjs';
import { readRegistry } from '../src/home.mjs';

function starterRepo(dir, { readme = '# My repo\n', gitignore = 'node_modules/\n' } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
  write(path.join(dir, 'README.md'), readme);
  if (gitignore != null) write(path.join(dir, '.gitignore'), gitignore);
}

test('add: empty repo with .git and README becomes a workspace, README kept, registered', () => {
  const base = tmp();
  const repo = path.join(base, 'pebble-aik');
  const readme = '# Pebble Pizza workspace\n';
  starterRepo(repo, { readme });
  const r = aik(['add', repo]);
  assert.equal(r.status, 0, `${r.stderr}${r.stdout}`);
  assert.ok(fs.existsSync(path.join(repo, 'aik.config.yaml')));
  assert.equal(readFile(path.join(repo, 'README.md')), readme);
  assert.match(r.stdout, /kept your file\(s\):.*README\.md/);
  assert.match(r.stdout, /Recorded pebble-aik/);
  const reg = readRegistry(TEST_AIK_HOME);
  assert.ok(reg.some((w) => w.path === fs.realpathSync(repo)));
  assert.match(r.stdout, /Next: cd .* && aik status/);
});

test('add: merges missing aik lines into an existing .gitignore', () => {
  const repo = path.join(tmp(), 'team-aik');
  starterRepo(repo, { gitignore: 'dist/\n' });
  assert.equal(aik(['add', repo]).status, 0);
  const gi = readFile(path.join(repo, '.gitignore'));
  assert.match(gi, /^dist\/$/m);
  assert.match(gi, /sources\/exports\/\*/);
  assert.match(gi, /\.aik\/local\.yaml/);
});

test('add: non-empty folder without config is rejected and nothing is written', () => {
  const base = tmp();
  const repo = path.join(base, 'busy');
  starterRepo(repo);
  fs.mkdirSync(path.join(repo, 'src'));
  write(path.join(repo, 'src', 'main.mjs'), '// app\n');
  const r = aik(['add', repo]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /not an aik workspace/);
  assert.match(r.stderr, /aik add only sets up an empty repository/);
  assert.match(r.stderr, /aik init/);
  assert.ok(!fs.existsSync(path.join(repo, 'aik.config.yaml')));
});

test('add: missing directory', () => {
  const missing = path.join(tmp(), 'nope');
  const r = aik(['add', missing]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Clone your team's repository first/);
});

test('init: scaffolds into an existing starter-only folder', () => {
  const base = tmp();
  const dir = path.join(base, 'fjord-aik');
  starterRepo(dir, { readme: '# Fjord\n' });
  const r = aik(['init', 'fjord-aik', dir, '--team', 'Fjord Freight']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(dir, 'aik.config.yaml')));
  assert.equal(readFile(path.join(dir, 'README.md')), '# Fjord\n');
});