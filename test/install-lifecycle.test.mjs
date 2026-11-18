// installed aik init/update lifecycle
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, tmp, write, aik, minimalPath } from './helpers.mjs';
import { parse } from '../engine/scripts/lib/yaml-lite.mjs';
import { splitFrontmatter } from '../engine/scripts/lib/frontmatter.mjs';
import { PKG, TAG, INSTALL, MARK, gitc, tagAtHead, makeRemote, home, install, installFromRemote, run } from './install-helpers.mjs';

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const snapshot = (dir) => fs.readdirSync(dir, { recursive: true }).filter((f) => !f.includes('.git/') && !f.endsWith('.git')).sort().join('\n');



test('install pins a release, takes another when asked, and does not step back from a newer one by itself', () => {
  const { h, env } = home();
  const remote = makeRemote();
  const src = { ...env, AIK_REPO_URL: remote.url, AIK_INSTALL_SOURCE: remote.dir };
  let r = install(src);
  assert.equal(r.status, 0, r.out);
  assert.equal(run(h, ['--version']).stdout.trim(), PKG.version);
  const pj = JSON.parse(fs.readFileSync(path.join(remote.dir, 'package.json'), 'utf8'));
  pj.version = '9.9.9';
  fs.writeFileSync(path.join(remote.dir, 'package.json'), JSON.stringify(pj, null, 2) + '\n');
  assert.equal(gitc(remote.dir, 'commit', '-q', '-am', 'release 9.9.9').status, 0);
  tagAtHead(remote.dir, 'v9.9.9');
  assert.equal(gitc(remote.dir, 'reset', '--hard', TAG).status, 0);
  r = install(src, ['--version', 'v9.9.9']);
  assert.equal(r.status, 0, r.out);
  assert.equal(run(h, ['--version']).stdout.trim(), '9.9.9');
  r = install(src);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, new RegExp(`is newer than main \\(v${PKG.version.replace(/\./g, '\\.')}\\)`));
  assert.equal(run(h, ['--version']).stdout.trim(), '9.9.9', 'still the newer one');
  r = install({ ...env, AIK_REPO_URL: remote.url, AIK_VERSION: 'v0.0.404' });
  assert.equal(r.status, 1);
  assert.match(r.out, /no release v0\.0\.404/);
});

test('install stops when the fetch fails, leaving nothing half-installed', () => {
  const { h, env } = home();
  const r = install({ ...env, AIK_REPO_URL: `file://${tmp('nothing-')}/missing` });
  assert.equal(r.status, 1);
  assert.match(r.out, /could not fetch/);
  assert.ok(!fs.existsSync(path.join(h, '.aik', 'engine')));
  assert.ok(!fs.existsSync(path.join(h, '.local', 'bin')));
});

test('from the installed command: init a workspace, doctor it, list it, update, and the skill follows', () => {
  const { h, env } = home();
  const remote = makeRemote();
  assert.equal(installFromRemote({ ...env, AIK_REPO_URL: remote.url }, remote).status, 0);
  const wsDir = path.join(h, 'fjord-aik');
  let r = run(h, ['init', 'fjord-aik', wsDir, '--team', 'Fjord Freight']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const ws = fs.realpathSync(wsDir);
  assert.equal(run(h, ['doctor', ws]).status, 0);
  r = run(h, ['list']);
  assert.match(r.stdout, /fjord-aik {2}\(Fjord Freight\)/);
  assert.match(r.stdout, new RegExp(`engine ${PKG.version.replace(/\./g, '\\.')}`));
  const rec = JSON.parse(fs.readFileSync(path.join(h, '.aik', 'workspaces.json'), 'utf8'));
  assert.deepEqual(Object.keys(rec.workspaces[0]).sort(), ['added', 'name', 'path', 'team'], 'the record holds nothing else');

  assert.match(run(h, ['update']).stdout, /aik is already at [0-9a-f]{7} \(main\)|\[4\/7\] skipped  install live engine — already at [0-9a-f]{7}/);
  // a later release appears upstream
  const pj = JSON.parse(fs.readFileSync(path.join(remote.dir, 'package.json'), 'utf8'));
  pj.version = '9.9.9';
  fs.writeFileSync(path.join(remote.dir, 'package.json'), JSON.stringify(pj, null, 2) + '\n');
  write(path.join(remote.dir, 'global/skills/aik/SKILL.md'), fs.readFileSync(path.join(remote.dir, 'global/skills/aik/SKILL.md'), 'utf8') + '\nA line from a later release.\n');
  gitc(remote.dir, 'commit', '-q', '-am', 'later');
  tagAtHead(remote.dir, 'v9.9.9');
  tagAtHead(remote.dir, 'v10.0.0-rc1');
  r = run(h, ['update', '--check']);
  assert.match(r.stdout, new RegExp(`\\[1/7\\] ok  channel — main \\(saved\\)\\naik ${esc(PKG.version)} at [0-9a-f]{7} \\(main channel\\); run without --check to pull the source clone and refresh.`));
  assert.equal(run(h, ['--version']).stdout.trim(), PKG.version, '--check changes nothing');
  r = run(h, ['update']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, new RegExp(`\\[4/7\\] ok  install live engine — aik ${esc(PKG.version)} -> 9\\.9\\.9`));
  assert.match(r.stdout, /fjord-aik .*: upgraded from 0\.\d+\.\d+ to 9\.9\.9/, 'the registered workspace moved in the same run');
  assert.equal(run(h, ['--version']).stdout.trim(), '9.9.9', 'the pre-release tag is not picked');
  assert.match(fs.readFileSync(path.join(h, '.cursor/skills/aik/SKILL.md'), 'utf8'), /A line from a later release/);
  r = run(h, ['list']);
  assert.doesNotMatch(r.stdout, /, older:/);
  assert.match(r.stdout, /engine 9\.9\.9/);
  // upgrade of one workspace still works from the installed engine, and finds nothing left to do
  r = run(h, ['upgrade', ws]);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /Nothing to do/);
  // downgrade only when asked for by name; the workspace refuses it, as documented, and the run says so and exits 1
  r = run(h, ['update', '--to', TAG]);
  assert.match(r.stdout, /older than the installed/);
  assert.match(r.stdout, /fjord-aik .*: skipped, The engine you are running is/);
  assert.equal(r.status, 1);
  assert.equal(run(h, ['--version']).stdout.trim(), PKG.version);
  assert.notEqual(run(h, ['upgrade', ws]).status, 0);
});

test('update refuses local changes, odd arguments and an engine it does not manage', () => {
  const { h, env } = home();
  assert.equal(install({ ...env, AIK_REPO_URL: makeRemote().url }).status, 0);
  write(path.join(h, '.aik/engine/src/extra.mjs'), '// local edit\n');
  let r = run(h, ['update']);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /local changes/);
  fs.rmSync(path.join(h, '.aik/engine/src/extra.mjs'));
  r = run(h, ['update', '--to', '../../etc']);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /release tag like v0\.4\.0/);
  r = run(h, ['update', '--to', 'v0.0.404']);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /No release v0\.0\.404/);
  // this checkout is not in the aik home: update leaves it alone
  r = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'aik'), 'update'], { encoding: 'utf8', env: { ...process.env, HOME: h, AIK_HOME: path.join(h, '.aik') } });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /not in the aik home/);
});

