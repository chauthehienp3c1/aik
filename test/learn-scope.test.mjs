import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmp, aik, node, ROOT, initWorkspaceCopy } from './helpers.mjs';

const LEARN = path.join(ROOT, 'engine/scripts/learn.mjs');
const learn = (ws, ...args) => node([LEARN, '--workspace', ws, ...args]);

const git = (cwd, ...args) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
};

function fixtureRepo(parent, name) {
  const dir = path.join(parent, name);
  fs.cpSync(path.join(ROOT, 'test/fixtures/learn-spring', name), dir, { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'learn fixture');
  return dir;
}

function wsWithRepos() {
  const base = tmp('learn-scope-');
  const ws = path.join(base, 'ws');
  assert.equal(initWorkspaceCopy('team', ws, ['--team', 'Team', '--no-git']).status, 0);
  const code = path.join(base, 'code');
  fs.mkdirSync(code);
  const order = fixtureRepo(code, 'order-service');
  const pay = fixtureRepo(code, 'payment-service');
  assert.equal(aik(['ingest', 'repo', order, pay], { cwd: ws }).status, 0);
  return { ws, order, pay };
}

test('scope defaults to every ingested repo', () => {
  const { ws } = wsWithRepos();
  const r = learn(ws, 'scope', '--json');
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.deepEqual(j.repos.map((x) => x.id).sort(), ['order-service', 'payment-service']);
});

test('scope rejects an unknown repo id', () => {
  const { ws } = wsWithRepos();
  const r = learn(ws, 'scope', 'missing-service');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /missing-service/);
  assert.match(r.stderr, /ingest/);
});