// `aik update`: one command that moves the installed engine, installs the global Cursor skills from the NEW engine, and brings every
// registered workspace level. Everything runs under a throwaway HOME with a local git repository standing in for GitHub; the
// workspaces are folders inside that HOME, and nothing here touches the real aik home, Cursor folder or any real workspace.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { write, ROOT, aik, tmp } from './helpers.mjs';
import { skillVerbs } from '../src/globalskills.mjs';

function expectedGlobalSkillNames() {
  return ['aik', ...skillVerbs(ROOT).map((v) => `aik-${v}`)].sort();
}
import { PKG, gitc, tagAtHead, makeRemote, home, installFromRemote, run } from './install-helpers.mjs';

const LATER = '9.9.9';
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A later release upstream: the version, and optionally a line added to the router template (to tell old code from new). */
function release(remote, version, { routerLine } = {}) {
  const pj = JSON.parse(fs.readFileSync(path.join(remote.dir, 'package.json'), 'utf8'));
  pj.version = version;
  fs.writeFileSync(path.join(remote.dir, 'package.json'), JSON.stringify(pj, null, 2) + '\n');
  if (routerLine) {
    const tpl = path.join(remote.dir, 'global/router.template.md');
    write(tpl, fs.readFileSync(tpl, 'utf8') + `\n${routerLine}\n`);
  }
  assert.equal(gitc(remote.dir, 'commit', '-q', '-am', `release ${version}`).status, 0);
  tagAtHead(remote.dir, `v${version}`);
}

// Each test needs its own remote and workspaces, but they are the same in every test, so each is built once per test process
// and copied. A copy of a git repository is the same repository, and a workspace holds no absolute path of its own. Copying
// and `aik add` take a fraction of the time of building one with `aik init`. Every test still gets fresh copies.
let remoteTemplate;
function remoteCopy() {
  remoteTemplate ??= makeRemote();
  const dir = path.join(tmp('aik-remote-'), 'aik');
  fs.cpSync(remoteTemplate.dir, dir, { recursive: true });
  return { dir, url: `file://${dir}` };
}

const workspaceTemplates = new Map();
/** Registers a workspace named `name` at `dir` with the installed `aik`, from a copy of a workspace made once with `aik init`. */
function addWorkspace(m, name, dir, team) {
  const key = `${name}\0${team}`;
  if (!workspaceTemplates.has(key)) {
    const made = path.join(tmp('aik-ws-template-'), name);
    const r = aik(['init', name, made, '--team', team], { env: { AIK_HOME: tmp('aik-template-home-') } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    workspaceTemplates.set(key, made);
  }
  fs.cpSync(workspaceTemplates.get(key), dir, { recursive: true });
  const a = run(m.h, ['add', dir]);
  assert.equal(a.status, 0, a.stderr + a.stdout);
}

/** A machine with the engine installed from the local remote, and the workspaces made through the installed command. */
function machine(names = []) {
  const { h, env } = home();
  const remote = remoteCopy();
  const r = installFromRemote(env, remote);
  assert.equal(r.status, 0, r.out);
  const wss = {};
  for (const n of names) {
    const dir = path.join(h, n);
    addWorkspace({ h }, n, dir, `Team ${n}`);
    wss[n] = fs.realpathSync(dir);
  }
  return { h, remote, wss, skills: path.join(h, '.cursor/skills'), registry: path.join(h, '.aik/workspaces.json') };
}

/** path -> content hash of every file under `dir` (the .git folder included unless `skipGit`). */
function tree(dir, { skipGit = false } = {}) {
  const out = {};
  for (const rel of fs.readdirSync(dir, { recursive: true })) {
    if (skipGit && (rel === '.git' || rel.startsWith(`.git${path.sep}`))) continue;
    const abs = path.join(dir, rel);
    if (fs.statSync(abs).isFile()) out[rel] = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
  }
  return out;
}

const pinOf = (ws) => /^engine_version:\s*"?([\d.]+)"?/m.exec(fs.readFileSync(path.join(ws, 'aik.config.yaml'), 'utf8'))?.[1];

test('one run is enough: from an engine that has `update` to a newer one, all fourteen global skills come from the NEW code, and a second run changes nothing', () => {
  const m = machine();
  release(m.remote, LATER, { routerLine: 'A line only the later release has.' });
  fs.rmSync(m.skills, { recursive: true });
  let r = run(m.h, ['update']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, new RegExp(`\\[4/7\\] ok  install live engine — aik ${esc(PKG.version)} -> ${esc(LATER)}`));
  assert.match(r.stdout, /Cursor commands \(\/aik and \/aik-<verb>, from any folder\): installed: \/aik/);
  const want = expectedGlobalSkillNames();
  const names = fs.readdirSync(m.skills).sort();
  assert.deepEqual(names, want, names.join(' '));
  for (const n of names.filter((x) => x !== 'aik')) {
    assert.match(fs.readFileSync(path.join(m.skills, n, 'SKILL.md'), 'utf8'), /A line only the later release has\./, `${n} was written by the new engine's code`);
  }
  assert.equal(run(m.h, ['--version']).stdout.trim(), LATER);
  assert.match(r.stdout, /Workspaces: none recorded/);

  const before = tree(m.skills);
  r = run(m.h, ['update']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /aik is already at [0-9a-f]{7} \(main\)|already at [0-9a-f]{7}/);
  assert.match(r.stdout, new RegExp(`: ${want.length} already current\\.`));
  assert.deepEqual(tree(m.skills), before, 'a second run changes nothing');
});

test('every registered workspace is brought level in the same run: per-workspace lines, hand edits saved, team files and other skills untouched, a bad one does not stop the rest, exit 1', () => {
  const m = machine(['alpha-aik', 'bravo-aik']);
  const { 'alpha-aik': a, 'bravo-aik': b } = m.wss;
  // team content and somebody else's skill and rule in alpha; a hand edit of an engine-managed file in bravo
  write(path.join(a, 'kb/team-notes.md'), 'The team wrote this.\n');
  write(path.join(a, '.cursor/skills/my-skill/SKILL.md'), 'not an aik skill\n');
  write(path.join(a, '.cursor/rules/team.mdc'), 'a team rule\n');
  fs.appendFileSync(path.join(b, 'WORKING-AGREEMENT.md'), '\nA hand edit.\n');
  const teamBefore = { notes: fs.readFileSync(path.join(a, 'kb/team-notes.md'), 'utf8'), skill: tree(path.join(a, '.cursor')) };
  // three that cannot be upgraded, listed FIRST in the record so that a later workspace being done proves they did not stop it:
  // a folder that is gone, a folder that is not a workspace, and a workspace already on a newer engine than the one installed
  const gone = path.join(m.h, 'gone-aik');
  addWorkspace(m, 'gone-aik', gone, 'Gone');
  const plain = path.join(m.h, 'plain-folder');
  write(path.join(plain, 'README.md'), 'not a workspace\n');
  const newer = path.join(m.h, 'newer-aik');
  addWorkspace(m, 'newer-aik', newer, 'Newer');
  const lockFile = path.join(newer, '.aik/engine.lock.json');
  const lock = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
  lock.engine_version = '99.0.0';
  fs.writeFileSync(lockFile, JSON.stringify(lock, null, 2) + '\n');
  const rec = JSON.parse(fs.readFileSync(m.registry, 'utf8'));
  const goneEntry = rec.workspaces.find((w) => w.name === 'gone-aik');
  const newerEntry = rec.workspaces.find((w) => w.name === 'newer-aik');
  rec.workspaces = [goneEntry, { name: 'plain-folder', team: '', path: fs.realpathSync(plain), added: '2026-11-16' }, newerEntry, ...rec.workspaces.filter((w) => !['gone-aik', 'newer-aik'].includes(w.name))];
  fs.writeFileSync(m.registry, JSON.stringify(rec, null, 2) + '\n');
  fs.rmSync(gone, { recursive: true });

  release(m.remote, LATER);
  for (const ws of [a, b]) { gitc(ws, 'add', '-A'); assert.equal(gitc(ws, 'commit', '-q', '-m', 'before update').status, 0); }
  // stale stat data in the index makes a plain `git status` rewrite the index: the update must not run one that does
  const later = new Date(Date.now() + 60_000);
  for (const ws of [a, b]) fs.utimesSync(path.join(ws, 'sources/manifest.yaml'), later, later);
  const gitBefore = { a: tree(path.join(a, '.git')), b: tree(path.join(b, '.git')) };

  let r = run(m.h, ['update']);
  assert.equal(r.status, 1, 'non-zero when any workspace was not brought level');
  const line = (name, ws) => new RegExp(`^ {2}${esc(name)} {2}${esc(ws)}: (.*)$`, 'm').exec(r.stdout)?.[1];
  assert.match(line('alpha-aik', a), new RegExp(`^upgraded from ${esc(PKG.version)} to ${esc(LATER)}$`));
  assert.match(line('bravo-aik', b), new RegExp(`^upgraded from ${esc(PKG.version)} to ${esc(LATER)}; 1 hand-edited engine file saved under \\.aik/backup/ first$`));
  assert.match(r.stdout, /warning:\s+gone-aik\s+.*folder not found; skipped \(drop it from the record with: aik remove gone-aik\)/);
  assert.match(line('plain-folder', fs.realpathSync(plain)), /^skipped, has no aik\.config\.yaml/);
  assert.match(line('newer-aik', fs.realpathSync(newer)), /^skipped, The engine you are running is 9\.9\.9 but the workspace is already on 99\.0\.0/);
  assert.match(r.stdout, /2 of 5 workspaces not brought level; the others were done\./);
  assert.match(r.stdout, /the changed files are uncommitted in this workspace's repository: commit them when convenient \(git was not touched\)/);
  assert.equal(pinOf(a), LATER);
  assert.equal(pinOf(b), LATER);
  assert.equal(pinOf(newer), PKG.version, 'the refused workspace was not written to');

  // the hand edit was saved before it was replaced; the team's own files and other skills did not move
  const backups = fs.readdirSync(path.join(b, '.aik/backup'), { recursive: true }).filter((f) => f.endsWith('WORKING-AGREEMENT.md'));
  assert.equal(backups.length, 1);
  assert.match(fs.readFileSync(path.join(b, '.aik/backup', backups[0]), 'utf8'), /A hand edit\./);
  assert.doesNotMatch(fs.readFileSync(path.join(b, 'WORKING-AGREEMENT.md'), 'utf8'), /A hand edit\./);
  assert.equal(fs.readFileSync(path.join(a, 'kb/team-notes.md'), 'utf8'), teamBefore.notes);
  assert.deepEqual(tree(path.join(a, '.cursor')), teamBefore.skill);
  // no git operation: HEAD, the index, the refs and every object are byte for byte as they were; the changes are plain working-tree changes
  assert.deepEqual(tree(path.join(a, '.git')), gitBefore.a);
  assert.deepEqual(tree(path.join(b, '.git')), gitBefore.b);
  assert.notEqual(gitc(a, 'status', '--porcelain').stdout.trim(), '', 'the refreshed files show up as ordinary uncommitted changes');

  // idempotent: the same command again changes no workspace file (the two bad ones are still reported, so it still exits 1)
  const snap = { a: tree(a), b: tree(b) };
  r = run(m.h, ['update']);
  assert.equal(r.status, 1);
  assert.match(line('alpha-aik', a), /^already current \(engine 9\.9\.9\)$/);
  assert.match(line('bravo-aik', b), /^already current \(engine 9\.9\.9\)$/);
  assert.deepEqual({ a: tree(a), b: tree(b) }, snap);
});

test('with every workspace in order the exit is 0; an engine that is already current still brings a lagging workspace level and restores a missing command', () => {
  const m = machine(['alpha-aik']);
  release(m.remote, LATER);
  let r = run(m.h, ['update', '--no-workspaces']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /Workspaces: skipped \(--no-workspaces\)/);
  assert.equal(pinOf(m.wss['alpha-aik']), PKG.version, '--no-workspaces leaves the workspaces alone');
  assert.equal(run(m.h, ['--version']).stdout.trim(), LATER);

  fs.rmSync(path.join(m.skills, 'aik-ask'), { recursive: true });
  r = run(m.h, ['update']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /aik is already at [0-9a-f]{7} \(main\)|already at [0-9a-f]{7}/);
  assert.match(r.stdout, /installed: \/aik-ask; \d+ already current/);
  assert.match(r.stdout, new RegExp(`alpha-aik {2}${esc(m.wss['alpha-aik'])}: upgraded from ${esc(PKG.version)} to ${esc(LATER)}`));
  assert.equal(pinOf(m.wss['alpha-aik']), LATER);
  assert.equal(run(m.h, ['doctor', m.wss['alpha-aik'], '--skip-tools']).status, 0);
  r = run(m.h, ['update']);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /alpha-aik .*: already current/);
});

test('update --check reports the engine, the commands and each workspace, and writes nothing', () => {
  const m = machine(['alpha-aik']);
  release(m.remote, LATER);
  fs.rmSync(path.join(m.skills, 'aik-ask'), { recursive: true });
  const before = { skills: tree(m.skills), ws: tree(m.wss['alpha-aik']), engine: run(m.h, ['--version']).stdout.trim() };
  const r = run(m.h, ['update', '--check']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, new RegExp(`aik ${esc(PKG.version)} at [0-9a-f]{7} \\(main channel\\)`));
  assert.deepEqual(tree(m.skills), before.skills);
  assert.deepEqual(tree(m.wss['alpha-aik']), before.ws);
  assert.equal(run(m.h, ['--version']).stdout.trim(), before.engine);
  // an engine that is current: the workspaces are still compared with it
  assert.equal(run(m.h, ['update', '--no-workspaces']).status, 0);
  const c = run(m.h, ['update', '--check']);
  assert.match(c.stdout, /alpha-aik .*: behind \(engine [\d.]+\); `aik update` brings it to 9\.9\.9/);
  assert.equal(pinOf(m.wss['alpha-aik']), PKG.version);
});

test('a missing recorded workspace does not fail update when the others succeed', () => {
  const m = machine(['alpha-aik']);
  const gone = path.join(m.h, 'ghost-aik');
  addWorkspace(m, 'ghost-aik', gone, 'Ghost');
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

test('update --check accepts --main and --to', () => {
  const m = machine();
  release(m.remote, LATER);
  let r = run(m.h, ['update', '--main', '--check', '--no-workspaces']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /\[1\/7\] ok  channel — main \(--main\)/);
  r = run(m.h, ['update', '--to', `v${LATER}`, '--check', '--no-workspaces']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /\[1\/7\] ok  channel — release \(--to v9\.9\.9\)/);
});

test('self-update is gone, update takes no folder, and a workspace that is behind is told to run `aik update`', () => {
  const m = machine(['alpha-aik']);
  let r = run(m.h, ['self-update']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /unknown command "self-update"/);
  assert.doesNotMatch(run(m.h, ['help']).stdout, /self-update/);
  r = run(m.h, ['update', m.wss['alpha-aik']]);
  assert.equal(r.status, 1);
  r = run(m.h, ['update', '--bogus']);
  assert.equal(r.status, 1);

  const lone = path.join(m.h, 'lone-aik');
  addWorkspace(m, 'lone-aik', lone, 'Lone');
  const rec = JSON.parse(fs.readFileSync(m.registry, 'utf8'));
  rec.workspaces = rec.workspaces.filter((w) => w.name !== 'lone-aik');
  fs.writeFileSync(m.registry, JSON.stringify(rec, null, 2) + '\n');
  release(m.remote, LATER);
  assert.equal(run(m.h, ['update', '--no-workspaces']).status, 0);
  r = run(m.h, ['list']);
  assert.match(r.stdout, /engine [\d.]+, older: run aik update\]/);
  r = run(m.h, ['doctor', m.wss['alpha-aik'], '--skip-tools']);
  assert.match(r.stdout, /Run `aik update` to move the workspace forward/);
  // a workspace not recorded yet (a fresh clone, made on the old engine) is not touched by update; recorded first, `aik update` reaches it
  r = run(m.h, ['update']);
  assert.doesNotMatch(r.stdout, /lone-aik/, 'an unrecorded workspace is not touched by update');
  assert.equal(pinOf(fs.realpathSync(lone)), PKG.version);
  assert.equal(run(m.h, ['add', lone]).status, 0);
  r = run(m.h, ['update']);
  assert.match(r.stdout, /lone-aik .*: upgraded from/);
});
