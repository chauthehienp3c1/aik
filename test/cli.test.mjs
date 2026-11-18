import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { aik, node, tmp, write, ROOT, DEMO } from './helpers.mjs';
import { upgradeWorkspace } from '../src/upgrade.mjs';

function initWs(name = 'team-x') {
  const dir = path.join(tmp(), name);
  const r = aik(['init', name, dir]);
  return { dir, ...r };
}

test('init creates a workspace that passes doctor, build-index --check and lint', () => {
  const { dir, status, stdout } = initWs();
  assert.equal(status, 0, stdout);
  for (const f of ['aik.config.yaml', 'AGENTS.md', '.aik/skills/onboard/SKILL.md', 'kb/index.md', 'sources/manifest.yaml', '.aik/engine.lock.json', '.gitignore']) {
    assert.ok(fs.existsSync(path.join(dir, f)), f);
  }
  assert.match(fs.readFileSync(path.join(dir, 'aik.config.yaml'), 'utf8'), new RegExp(`engine_version: "${JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version.replace(/\./g, '\\.')}"`));
  assert.ok(!fs.existsSync(path.join(dir, 'roles')), 'init writes no roles/ folder');
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'aik.config.yaml'), 'utf8'), /^roles:/m, 'init writes no roles: list');
  assert.equal(aik(['doctor', dir]).status, 0);
  assert.equal(node([path.join(dir, 'scripts', 'lint-kb.mjs'), '--workspace', dir]).status, 0);
  assert.equal(node([path.join(dir, 'scripts', 'build-index.mjs'), '--workspace', dir, '--check']).status, 0);
  assert.ok(fs.existsSync(path.join(dir, '.git')));
});

test('init rejects crafted names and non-empty targets, and writes nothing outside the target', () => {
  const base = tmp();
  for (const bad of ['../evil', 'a/b', 'UPPER', '-x', '', 'a b', 'x;rm']) {
    const r = aik(['init', bad, path.join(base, 'out')]);
    assert.notEqual(r.status, 0, `name "${bad}" should be rejected`);
  }
  assert.ok(!fs.existsSync(path.join(base, 'out')));
  const dir = path.join(base, 'occupied');
  write(path.join(dir, 'keep.txt'), 'x');
  const r = aik(['init', 'ok-name', dir]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /starter files alone/);
  assert.equal(fs.readFileSync(path.join(dir, 'keep.txt'), 'utf8'), 'x');
  // a hostile --team cannot inject YAML
  const r2 = aik(['init', 'team-y', path.join(base, 'y'), '--team', 'Evil"\nengine_version: 9.9.9']);
  assert.notEqual(r2.status, 0);
  const r3 = aik(['init', 'team-z', path.join(base, 'z'), '--team', 'Quote "Inc": a # b']);
  assert.equal(r3.status, 0, r3.stderr);
  assert.match(fs.readFileSync(path.join(base, 'z', 'aik.config.yaml'), 'utf8'), /team: "Quote \\"Inc\\": a # b"/);
});

test('upgrade: up to date reports nothing; never touches team content; backs up hand-edited engine files', async () => {
  const { dir } = initWs();
  const logs = [];
  const log = (m) => logs.push(m);
  const r0 = await upgradeWorkspace(dir, { check: true, log });
  assert.equal(r0.changes, 0);

  // team edits that must survive, engine edit that must be backed up and replaced
  const kb = path.join(dir, 'kb', 'orientation.md');
  fs.appendFileSync(kb, '\nTEAM EDIT\n');
  fs.mkdirSync(path.join(dir, 'roles'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'roles', 'developer.md'), '# Developer: reading path\n\nTEAM ROLE EDIT\n');
  fs.appendFileSync(path.join(dir, 'AGENTS.md'), '\nHAND EDIT\n');
  fs.writeFileSync(path.join(dir, 'aik.config.yaml'), fs.readFileSync(path.join(dir, 'aik.config.yaml'), 'utf8').replace('max_age_days: 90', 'max_age_days: 30'));
  const r1 = await upgradeWorkspace(dir, { log });
  assert.equal(r1.applied, true);
  assert.match(fs.readFileSync(kb, 'utf8'), /TEAM EDIT/);
  assert.match(fs.readFileSync(path.join(dir, 'roles', 'developer.md'), 'utf8'), /TEAM ROLE EDIT/);
  assert.match(fs.readFileSync(path.join(dir, 'aik.config.yaml'), 'utf8'), /max_age_days: 30/);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8'), /HAND EDIT/);
  const backups = fs.readdirSync(path.join(dir, '.aik', 'backup'));
  assert.equal(backups.length, 1);
  assert.match(fs.readFileSync(path.join(dir, '.aik', 'backup', backups[0], 'AGENTS.md'), 'utf8'), /HAND EDIT/);
});

test('upgrade ignores lock entries that point at team content or outside the workspace', async () => {
  const { dir } = initWs();
  const lockFile = path.join(dir, '.aik', 'engine.lock.json');
  const lock = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
  const victim = path.join(dir, 'kb', 'orientation.md');
  const outside = path.join(tmp(), 'outside.txt');
  fs.writeFileSync(outside, 'precious');
  lock.files['kb/orientation.md'] = 'deadbeef';
  lock.files['../../outside.txt'] = 'deadbeef';
  lock.files['/etc/hosts'] = 'deadbeef';
  fs.writeFileSync(lockFile, JSON.stringify(lock));
  const before = fs.readFileSync(victim, 'utf8');
  const logs = [];
  await upgradeWorkspace(dir, { log: (m) => logs.push(m) });
  assert.equal(fs.readFileSync(victim, 'utf8'), before);
  assert.equal(fs.readFileSync(outside, 'utf8'), 'precious');
  assert.ok(logs.some((l) => /outside the managed area/.test(l)));
  assert.equal(JSON.parse(fs.readFileSync(lockFile, 'utf8')).files['kb/orientation.md'], undefined);
});

test('upgrade removes engine files the new engine no longer ships, and runs schema migrations', async () => {
  // a fake "next" engine: a copy of this one at 0.4.0 with schema 4, a removed skill file and a migration
  const engineRoot = tmp('fake-engine-');
  for (const d of ['engine', 'workspace-template', 'docs']) fs.cpSync(path.join(ROOT, d), path.join(engineRoot, d), { recursive: true });
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  pkg.version = '9.0.0';
  write(path.join(engineRoot, 'package.json'), JSON.stringify(pkg));
  write(path.join(engineRoot, 'engine', 'schema', 'version.json'), JSON.stringify({ schema_version: 4 }));
  write(path.join(engineRoot, 'engine', 'schema', 'migrations', '0003-from-3-to-4.mjs'), `
    import fs from 'node:fs'; import path from 'node:path';
    export async function migrate({ workspace }) {
      fs.appendFileSync(path.join(workspace, 'CHANGELOG.md'), '\\n- migrated to schema 4\\n');
      return ['appended a note to CHANGELOG.md'];
    }`);
  fs.rmSync(path.join(engineRoot, 'engine', 'templates', 'decision.md'));

  const { dir } = initWs();
  const cfgFile = path.join(dir, 'aik.config.yaml');
  fs.writeFileSync(cfgFile, fs.readFileSync(cfgFile, 'utf8').replace(/^schema_version: \d+/m, 'schema_version: 3'));
  assert.ok(fs.existsSync(path.join(dir, 'templates', 'decision.md')));
  const logs = [];
  const r = await upgradeWorkspace(dir, { engineRoot, log: (m) => logs.push(m) });
  assert.equal(r.applied, true);
  assert.ok(!fs.existsSync(path.join(dir, 'templates', 'decision.md')));
  assert.match(fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8'), /migrated to schema 4/);
  const cfg = fs.readFileSync(path.join(dir, 'aik.config.yaml'), 'utf8');
  assert.match(cfg, /engine_version: "9\.0\.0"/);
  assert.match(cfg, /schema_version: 4/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, '.aik', 'engine.lock.json'), 'utf8')).engine_version, '9.0.0');
  // and an older engine refuses to downgrade
  await assert.rejects(() => upgradeWorkspace(dir, { log() {} }), /downgrades are not supported/);
});

test('doctor flags a missing engine file, a version mismatch and an unignored exports folder', () => {
  const { dir } = initWs();
  fs.rmSync(path.join(dir, 'scripts', 'check-stale.mjs'));
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules/\n');
  const r = aik(['doctor', dir]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /engine file missing: scripts\/check-stale\.mjs/);
  assert.match(r.stdout, /does not exclude sources\/exports/);
  const dir2 = initWs('team-w').dir;
  fs.writeFileSync(path.join(dir2, 'aik.config.yaml'), fs.readFileSync(path.join(dir2, 'aik.config.yaml'), 'utf8').replace(/engine_version: "[^"]+"/, 'engine_version: "0.0.9"'));
  const r2 = aik(['doctor', dir2]);
  assert.equal(r2.status, 1);
  assert.match(r2.stdout, /pins engine 0\.0\.9/);
});

test('the committed demo workspace is in step with the engine', () => {
  const r = aik(['upgrade', DEMO, '--check']);
  assert.equal(r.status, 0, `run \`npm run demo:sync\`:\n${r.stdout}`);
});
