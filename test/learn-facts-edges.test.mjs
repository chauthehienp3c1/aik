import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmp, aik, node, ROOT } from './helpers.mjs';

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
  const base = tmp('learn-facts-');
  const ws = path.join(base, 'ws');
  assert.equal(aik(['init', 'team', ws, '--team', 'Team', '--no-git']).status, 0);
  const code = path.join(base, 'code');
  fs.mkdirSync(code);
  const order = fixtureRepo(code, 'order-service');
  const pay = fixtureRepo(code, 'payment-service');
  assert.equal(aik(['ingest', 'repo', order, pay], { cwd: ws }).status, 0);
  return ws;
}

test('facts cite file and line for Spring anchors on the fixture', () => {
  const ws = wsWithRepos();
  const r = learn(ws, 'facts', 'order-service');
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  const postOrders = j.facts.find((f) => f.kind === 'in' && f.subkind === 'rest' && f.name === 'Post /orders');
  assert.ok(postOrders, 'Post /orders mapping');
  assert.equal(postOrders.file, 'src/main/java/com/fictionmart/order/OrderController.java');
  assert.ok(postOrders.first >= 10 && postOrders.first <= 16);
  const kafkaSend = j.facts.find((f) => f.kind === 'out' && f.subkind === 'kafka' && f.name === 'order.created');
  assert.ok(kafkaSend, 'literal kafka topic');
  assert.match(kafkaSend.file, /OrderEventProducer\.java/);
  const unresolved = j.facts.find((f) => f.kind === 'out' && f.subkind === 'kafka' && f.resolved === false);
  assert.ok(unresolved, 'non-literal kafka topic');
});

test('edges join kafka and rest, report unmatched and unresolved', () => {
  const ws = wsWithRepos();
  const r = learn(ws, 'edges', '--json');
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.ok(j.edges.some((e) => e.type === 'kafka' && e.what === 'order.created' && e.status === 'matched'), 'kafka match');
  assert.ok(j.edges.some((e) => e.type === 'kafka' && e.what === 'billing.invoice' && e.status === 'unmatched'), 'unmatched kafka');
  assert.ok(j.edges.some((e) => e.type === 'kafka' && e.status === 'unresolved'), 'unresolved topic');
  assert.ok(j.edges.some((e) => e.type === 'rest' && e.what === '/payments/charge' && e.status === 'matched'), 'rest feign');
  assert.ok(j.edges.some((e) => e.type === 'cache' && e.what === 'order:cache'), 'shared redis prefix');
  const matched = j.edges.find((e) => e.type === 'kafka' && e.status === 'matched');
  assert.ok(matched.from.file && matched.from.first && matched.to.file && matched.to.first);
});