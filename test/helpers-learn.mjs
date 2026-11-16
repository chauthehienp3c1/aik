import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmp, aik, ROOT } from './helpers.mjs';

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

export function wsWithLearnRepos() {
  const base = tmp('learn-ws-');
  const ws = path.join(base, 'ws');
  const init = aik(['init', 'team', ws, '--team', 'Team', '--no-git']);
  if (init.status !== 0) throw new Error(init.stderr);
  const code = path.join(base, 'code');
  fs.mkdirSync(code);
  const order = fixtureRepo(code, 'order-service');
  const pay = fixtureRepo(code, 'payment-service');
  const ing = aik(['ingest', 'repo', order, pay], { cwd: ws });
  if (ing.status !== 0) throw new Error(ing.stderr);
  return { ws, order, pay, base };
}