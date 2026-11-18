// Fast contracts for `aik update`: missing registry paths, and --main / --to channel flags.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { write } from './helpers.mjs';
import { PKG, gitc, tagAtHead, makeRemote, home, installFromRemote, run } from './install-helpers.mjs';

const LATER = '9.9.9';

function release(remote, version) {
  const pj = JSON.parse(fs.readFileSync(path.join(remote.dir, 'package.json'), 'utf8'));
  pj.version = version;
  fs.writeFileSync(path.join(remote.dir, 'package.json'), JSON.stringify(pj, null, 2) + '\n');
  assert.equal(gitc(remote.dir, 'commit', '-q', '-am', `release ${version}`).status, 0);
  tagAtHead(remote.dir, `v${version}`);
}

function machine(names = []) {
  const { h, env } = home();
  const remote = makeRemote();
  const r = installFromRemote(env, remote);
  assert.equal(r.status, 0, r.out);
  const wss = {};
  for (const n of names) {
    const dir = path.join(h, n);
    const i = run(h, ['init', n, dir, '--team', `Team ${n}`]);
    assert.equal(i.status, 0, i.stderr + i.stdout);
    wss[n] = fs.realpathSync(dir);
  }
  return { h, remote, wss, registry: path.join(h, '.aik/workspaces.json') };
}

test('a missing recorded workspace does not fail update when the others succeed', () => {
  const m = machine(['alpha-aik']);
  const gone = path.join(m.h, 'ghost-aik');
  assert.equal(run(m.h, ['init', 'ghost-aik', gone, '--team', 'Ghost']).status, 0);
  const rec = JSON.parse(fs.readFileSync(m.registry, 'utf8'));
  rec.workspaces.unshift(rec.workspaces.find((w) => w.name === 'ghost-aik'));
  fs.writeFileSync(m.registry, JSON.stringify(rec, null, 2) + '\n');
  fs.rmSync(gone, { recursive: true });
  release(m.remote, LATER);
  const r = run(m.h, ['update']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /aik remove ghost-aik/);
  assert.match(r.stdout, /alpha-aik .*: upgraded from/);
});

test('update --check accepts --main, --release and --to', () => {
  const m = machine();
  release(m.remote, LATER);
  let r = run(m.h, ['update', '--check', '--no-workspaces']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /\[1\/7\] ok  channel — main/);
  r = run(m.h, ['update', '--main', '--check', '--no-workspaces']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /\[1\/7\] ok  channel — main \(--main\)/);
  r = run(m.h, ['update', '--release', '--check', '--no-workspaces']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /\[1\/7\] ok  channel — release \(--release\)/);
  r = run(m.h, ['update', '--to', `v${LATER}`, '--check', '--no-workspaces']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /\[1\/7\] ok  channel — release \(--to v9\.9\.9\)/);
});

test('site-sidebar.mjs loads after engine sync', async () => {
  const { buildNewcomerSidebar } = await import('../engine/scripts/lib/site-sidebar.mjs');
  assert.ok(typeof buildNewcomerSidebar === 'function');
  assert.deepEqual(buildNewcomerSidebar([{ rel: 'kb/index.md', text: '' }]), ['index']);
});