import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmp, aik, ROOT, initWorkspaceCopy } from './helpers.mjs';

export const git = (cwd, ...args) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
};

export function fixtureRepo(parent, name) {
  const dir = path.join(parent, name);
  fs.cpSync(path.join(ROOT, 'test/fixtures/learn-spring', name), dir, { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'learn fixture');
  return dir;
}

let fixtureRoots;
export function getLearnFixtureRepos() {
  if (fixtureRoots) return fixtureRoots;
  const base = tmp('learn-fixture-');
  const code = path.join(base, 'code');
  fs.mkdirSync(code);
  fixtureRoots = {
    base,
    order: fixtureRepo(code, 'order-service'),
    pay: fixtureRepo(code, 'payment-service'),
  };
  return fixtureRoots;
}

let learnWsMemo;
export function wsWithLearnRepos() {
  if (learnWsMemo) return learnWsMemo;
  const { order, pay, base } = getLearnFixtureRepos();
  const ws = path.join(base, 'ws');
  const init = initWorkspaceCopy('team', ws, ['--team', 'Team', '--no-git']);
  if (init.status !== 0) throw new Error(init.stderr);
  const ing = aik(['ingest', 'repo', order, pay], { cwd: ws });
  if (ing.status !== 0) throw new Error(ing.stderr);
  learnWsMemo = { ws, order, pay, base };
  return learnWsMemo;
}