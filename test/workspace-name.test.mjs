import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { defaultTeamFromName, stripWorkspaceNameSuffix } from '../engine/scripts/lib/workspace-name.mjs';
import { defaultTeam } from '../src/init.mjs';
import { matchName } from '../src/resolve.mjs';
import { aik, tmp } from './helpers.mjs';

test('defaultTeam strips -aik, -workspace, -kb, -knowledge once', () => {
  assert.equal(defaultTeam('acme-aik'), 'Acme');
  assert.equal(defaultTeam('acme-workspace'), 'Acme');
  assert.equal(defaultTeam('acme-kb'), 'Acme');
  assert.equal(defaultTeam('acme-knowledge'), 'Acme');
  assert.equal(defaultTeam('knowledge-hub'), 'Knowledge Hub');
  assert.equal(defaultTeamFromName('acme-aik'), defaultTeam('acme-aik'));
});

test('stripWorkspaceNameSuffix leaves names with no known suffix unchanged', () => {
  assert.equal(stripWorkspaceNameSuffix('knowledge-hub'), 'knowledge-hub');
  assert.equal(stripWorkspaceNameSuffix('acme'), 'acme');
});

test('resolve @acme matches acme-workspace and acme-kb', () => {
  const home = tmp('aik-home-');
  const base = tmp('ws-base-');
  const env = { AIK_HOME: home };
  const mk = (name, team) => {
    const dir = path.join(base, name);
    fs.mkdirSync(base, { recursive: true });
    const r = aik(['init', name, dir, '--team', team], { env });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return fs.realpathSync(dir);
  };
  const wsWorkspace = mk('acme-workspace', 'Acme');
  const wsKb = mk('acme-kb', 'Acme');
  mk('other-aik', 'Other');
  const pool = [
    { name: 'acme-workspace', team: 'Acme', path: wsWorkspace },
    { name: 'acme-kb', team: 'Acme', path: wsKb },
  ];
  assert.deepEqual(matchName('@acme', pool).map((w) => w.name).sort(), ['acme-kb', 'acme-workspace']);
  assert.deepEqual(matchName('acme', pool).map((w) => w.name).sort(), ['acme-kb', 'acme-workspace']);
});

test('pebble-aik name aliases are unchanged', () => {
  const home = tmp('aik-home-');
  const base = tmp('ws-base-');
  const env = { AIK_HOME: home };
  const dir = path.join(base, 'pebble-aik');
  fs.mkdirSync(base, { recursive: true });
  assert.equal(aik(['init', 'pebble-aik', dir, '--team', 'Pebble'], { env }).status, 0);
  const pool = [{ name: 'pebble-aik', team: 'Pebble', path: fs.realpathSync(dir) }];
  for (const n of ['pebble-aik', 'pebble', '@pebble']) {
    assert.deepEqual(matchName(n, pool).map((w) => w.path), [fs.realpathSync(dir)], n);
  }
});

test('init without --team prints derived team line', () => {
  const base = tmp('init-out-');
  const dir = path.join(base, 'acme-workspace');
  const r = aik(['init', 'acme-workspace', dir], { env: { AIK_HOME: tmp('init-home-') } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Team: "Acme" \(from the name; pass --team "<Team>" to set it\)/);
});
