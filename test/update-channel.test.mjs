import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { resolveUpdateChannel, RELEASE_MIGRATE_NOTICE } from '../src/update.mjs';
import { writeInstallChannel } from '../src/update-state.mjs';
import { PKG, makeRemote, home, installFromRemote, aikStateHome, run } from './install-helpers.mjs';

test('resolveUpdateChannel: default main; --release and --to use release', () => {
  assert.deepEqual(resolveUpdateChannel({ state: {}, to: undefined, main: false, release: false }), {
    channel: 'main',
    reason: 'default (main branch)',
    migrateFromRelease: false,
  });
  assert.equal(resolveUpdateChannel({ state: { channel: 'release' }, to: undefined, main: false, release: false }).channel, 'main');
  assert.equal(resolveUpdateChannel({ state: { channel: 'release' }, to: undefined, main: false, release: false }).migrateFromRelease, true);
  assert.equal(resolveUpdateChannel({ state: {}, to: 'v1.0.0', main: false, release: false }).channel, 'release');
  assert.equal(resolveUpdateChannel({ state: {}, to: undefined, main: false, release: true }).reason, '--release');
});

test('saved release channel migrates to main with notice on plain update', () => {
  const { h, env } = home();
  const remote = makeRemote();
  assert.equal(installFromRemote({ ...env, AIK_NO_MODIFY_PATH: '1' }, remote).status, 0);
  writeInstallChannel(aikStateHome(h), { channel: 'release', releaseTag: `v${PKG.version}` });
  const state = JSON.parse(fs.readFileSync(path.join(h, '.aik/update-state.json'), 'utf8'));
  assert.equal(state.channel, 'release');
  const r = run(h, ['update', '--check', '--no-workspaces'], { AIK_UPDATE_SKIP_DOWNLOAD: '1' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /\[1\/7\] ok  channel — main \(default\)/);
  assert.match(r.stdout, new RegExp(RELEASE_MIGRATE_NOTICE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\$/g, '\\$')));
});