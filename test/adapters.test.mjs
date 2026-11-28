// Source adapters: the schema, the resolver, `aik adapters` / `set` / `remove`, and what status and lint say about them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { aik, tmp, write, readFile, TEST_CURSOR_HOME, initWorkspaceCopy } from './helpers.mjs';
import { aikVerb } from './helpers-verb.mjs';
import { loadSchema } from '../engine/scripts/lib/workspace.mjs';
import { validate } from '../engine/scripts/lib/schema.mjs';
import { resolveAdapter, readProvides, checkSkill, parseValue, describeAdapters, editAdaptersBlock } from '../engine/scripts/lib/adapters.mjs';
import { setAdapter, removeAdapter } from '../engine/scripts/adapters.mjs';

const ENV = { AIK_CURSOR_HOME: TEST_CURSOR_HOME, PATH: process.env.PATH };

function initWs(name = 'team-x') {
  const dir = path.join(tmp(), name);
  const r = initWorkspaceCopy(name, dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return dir;
}
const cfgPath = (ws) => path.join(ws, 'aik.config.yaml');
const skill = (ws, name, provides = '[docs.fetch, docs.search]') => write(path.join(ws, 'adapters', name, 'SKILL.md'), `---\nname: ${name}\ndescription: "Fetch: pages from somewhere"\nprovides: ${provides}\n---\nbody\n`);
const adaptersOf = (ws) => aikVerb('adapters', [], { cwd: ws });

// ---- the config schema ------------------------------------------------------------------------------------------------------

const BASE = { schema_version: 4, workspace: 'x', team: 'X', engine_version: '0.13.0', engine_source: 'https://example.com', roles: ['developer'], sources: [], publish: [] };
const errorsFor = (adapters) => validate({ ...BASE, adapters }, loadSchema('config'));

test('schema: every allowed adapter form is accepted, and a config without the block is still valid', () => {
  assert.deepEqual(validate(BASE, loadSchema('config')), []);
  assert.deepEqual(errorsFor({
    confluence: { kind: 'skill', name: 'conf-export', path: 'adapters/conf-export', approved_by: 'Ada Example' },
    onedrive: { kind: 'mcp', server: 'ms-365' },
    rally: { use: 'own', todo: true },
    'github-pr': { kind: 'cli', command: 'gh' },
    pdf: { enabled: false },
    markdown: 'manual',
    transcript: { teams: { use: 'own' }, zoom: { kind: 'mcp', server: 'zoom', write: false } },
  }), []);
  assert.deepEqual(errorsFor({ transcript: 'manual' }), []);
  assert.deepEqual(errorsFor({ transcript: { kind: 'skill', name: 'tr', path: '.cursor/skills/tr' } }), []);
});

test('schema: a skill path must stay inside the workspace and out of .aik; unknown fields, types and shapes are refused', () => {
  const bad = (a, re) => { const e = errorsFor(a); assert.ok(e.length, JSON.stringify(a)); assert.match(e.join('\n'), re, JSON.stringify(a)); };
  for (const p of ['.aik/adapters/x', '.aik', '/etc/x', '../x', 'a/../../x', 'a b', 'adapters/x/..']) bad({ confluence: { kind: 'skill', name: 'x', path: p } }, /path/);
  bad({ confluence: { kind: 'skill', name: 'x' } }, /must be manual|exactly one/);
  bad({ confluence: { kind: 'cli', command: 'gh pr list' } }, /command|must be manual|exactly one/);
  bad({ confluence: { kind: 'cli', command: 'curl; rm -rf' } }, /command|must be manual|exactly one/);
  bad({ confluence: { enabled: true } }, /must be manual|exactly one/);
  bad({ confluence: { kind: 'mcp', server: 'x', token: 'abc' } }, /must be manual|exactly one/);
  bad({ confluence: 'automatic' }, /must be manual|exactly one/);
  bad({ jira: 'manual' }, /unknown field/);
  bad({ transcript: { meet: 'manual' } }, /must be one adapter|exactly one/);
  bad({ confluence: { use: 'own', approved_by: 'a\nb' } }, /approved_by|must be manual|exactly one/);
});

// ---- the resolver ---------------------------------------------------------------------------------------------------------

test('resolver: team beats connector beats personal; required blocks personal without break-glass', () => {
  const ws = initWs();
  assert.deepEqual(['manual', 'default'], (({ provider, origin }) => [provider.kind, origin])(resolveAdapter(ws, 'confluence', { env: ENV })));
  fs.appendFileSync(cfgPath(ws), '\nadapters:\n  confluence: { kind: mcp, server: from-team }\n');
  let r = resolveAdapter(ws, 'confluence', { env: ENV });
  assert.deepEqual([r.provider.kind, r.provider.server, r.origin], ['mcp', 'from-team', 'team']);
  write(path.join(ws, '.aik', 'local.yaml'), 'repo_paths: {}\nadapters:\n  confluence:\n    kind: cli\n    command: gh\n');
  r = resolveAdapter(ws, 'confluence', { env: ENV });
  assert.equal(r.origin, 'team', 'team non-required still beats personal');
  skill(ws, 'conf-export');
  write(cfgPath(ws), `${readFile(cfgPath(ws)).split('\nadapters:')[0]}\nadapters:\n  confluence: { kind: skill, name: conf-export, path: adapters/conf-export, required: true }\n`);
  r = resolveAdapter(ws, 'confluence', { env: ENV });
  assert.equal(r.origin, 'team');
  assert.equal(r.required, true);
  r = resolveAdapter(ws, 'confluence', { env: { ...ENV, AIK_ADAPTER_CONFLUENCE: 'skill:mine' } });
  assert.equal(r.origin, 'team', 'env cannot override required team');
  const home = tmp('cursor-home-precedence-');
  write(path.join(home, 'mcp.json'), JSON.stringify({ mcpServers: { 'atlassian-remote': { url: 'https://mcp.atlassian.com/v2/mcp' } } }));
  write(cfgPath(ws), readFile(cfgPath(ws)).replace(/^adapters:[\s\S]*$/m, '').replace(/\n*$/, '\n'));
  write(path.join(ws, '.aik', 'local.yaml'), 'repo_paths: {}\n');
  r = resolveAdapter(ws, 'confluence', { env: { ...ENV, AIK_CURSOR_HOME: home } });
  assert.equal(r.origin, 'connector');
});

test('resolver: a value that does not validate is skipped with a warning, never reinterpreted', () => {
  const ws = initWs();
  fs.appendFileSync(cfgPath(ws), '\nadapters:\n  rally: { use: own, todo: true }\n');
  const r = resolveAdapter(ws, 'rally', { env: { ...ENV, AIK_ADAPTER_RALLY: 'skill:Bad Name' } });
  assert.equal(r.provider.kind, 'own');
  assert.equal(r.origin, 'team');
  // invalid env is below team; it is ignored without a warning once team decides
  assert.equal(r.warnings.filter((w) => /AIK_ADAPTER_RALLY/.test(w)).length, 0);
  const ws2 = initWs('team-z');
  write(path.join(ws2, '.aik', 'local.yaml'), 'repo_paths: {}\nadapters:\n  rally: { kind: cli, command: "a b" }\n');
  const r2 = resolveAdapter(ws2, 'rally', { env: ENV });
  assert.equal(r2.origin, 'default');
  assert.match(r2.warnings.join('\n'), /\.aik\/local\.yaml/);
});

test('resolver: transcript providers answer to their own entry, then to the shared one, in every layer', () => {
  const ws = initWs();
  fs.appendFileSync(cfgPath(ws), '\nadapters:\n  transcript:\n    zoom: { use: own, todo: true }\n');
  assert.equal(resolveAdapter(ws, 'transcript.zoom', { env: ENV }).provider.kind, 'own');
  assert.equal(resolveAdapter(ws, 'transcript.teams', { env: ENV }).origin, 'default');
  assert.equal(resolveAdapter(ws, 'transcript.teams', { env: { ...ENV, AIK_ADAPTER_TRANSCRIPT: 'off' } }).provider.kind, 'off');
  fs.appendFileSync(cfgPath(ws), '\nadapters:\n  transcript: manual\n');
  assert.equal(resolveAdapter(ws, 'transcript.zoom', { env: { ...ENV, AIK_ADAPTER_TRANSCRIPT_ZOOM: 'cli:zoomdl', AIK_ADAPTER_TRANSCRIPT: 'off' } }).provider.command, 'zoomdl');
  const ws2 = initWs('team-y');
  fs.appendFileSync(cfgPath(ws2), '\nadapters:\n  transcript: { use: own }\n');
  assert.equal(resolveAdapter(ws2, 'transcript.teams', { env: ENV }).provider.kind, 'own');
  assert.equal(resolveAdapter(ws2, 'transcript.zoom', { env: ENV }).provider.kind, 'own');
});

test('skills: provides: is read in every YAML spelling, and a description with a colon does not matter', () => {
  assert.deepEqual(readProvides('---\nname: a\nprovides: [docs.fetch, "docs.search"]\n---\n'), ['docs.fetch', 'docs.search']);
  assert.deepEqual(readProvides('---\nname: a\nprovides: docs.fetch\n---\n'), ['docs.fetch']);
  assert.deepEqual(readProvides('---\nname: a\ndescription: x: y\nprovides:\n  - files.fetch   # comment\n  - docs.fetch\nother: 1\n---\n'), ['files.fetch', 'docs.fetch']);
  assert.deepEqual(readProvides('---\nname: a\n---\nprovides: docs.fetch\n'), []);
  assert.deepEqual(readProvides('no frontmatter'), []);
});

test('skills: the folder must exist, be the team\'s (not engine-owned), stay inside the workspace, and declare the capability', () => {
  const ws = initWs();
  skill(ws, 'ok');
  skill(ws, 'wrong', '[tickets.get]');
  assert.equal(checkSkill(ws, 'adapters/ok', 'docs.fetch').ok, true);
  assert.match(checkSkill(ws, 'adapters/wrong', 'docs.fetch').problem, /does not declare "provides: docs\.fetch".*tickets\.get/);
  assert.match(checkSkill(ws, 'adapters/none', 'docs.fetch').problem, /does not exist/);
  for (const p of ['.aik/adapters', '.cursor/skills/aik-ask', 'scripts/x', '../outside', '/abs']) assert.equal(checkSkill(ws, p, 'docs.fetch').ok, false, p);
  assert.match(checkSkill(ws, '.cursor/skills/aik-ask', 'docs.fetch').problem, /engine-owned/);
  // a SKILL.md that is a symlink out of the workspace does not count
  const outside = path.join(tmp(), 'SKILL.md');
  fs.writeFileSync(outside, '---\nname: x\nprovides: [docs.fetch]\n---\n');
  fs.mkdirSync(path.join(ws, 'adapters', 'link'), { recursive: true });
  fs.symlinkSync(outside, path.join(ws, 'adapters', 'link', 'SKILL.md'));
  assert.match(checkSkill(ws, 'adapters/link', 'docs.fetch').problem, /outside the workspace/);
});

// ---- aik adapters set / remove ----------------------------------------------------------------------------------------------

test('set validates the skill, then edits only the adapters block: every other line and comment is untouched', async () => {
  const ws = initWs();
  const before = readFile(cfgPath(ws));
  await assert.rejects(() => setAdapter(ws, 'confluence', 'skill:nope', { env: ENV }), /does not exist/);
  skill(ws, 'wrong', '[tickets.get]');
  await assert.rejects(() => setAdapter(ws, 'confluence', 'skill:wrong', { env: ENV }), /provides: docs\.fetch/);
  assert.equal(readFile(cfgPath(ws)), before, 'a refused set writes nothing');
  skill(ws, 'conf-export');
  await setAdapter(ws, 'confluence', 'skill:conf-export', { env: ENV });
  await setAdapter(ws, 'rally', 'own', { env: ENV });
  await setAdapter(ws, 'github-pr', 'cli:gh', { env: ENV, approvedBy: 'Ada Example' });
  const after = readFile(cfgPath(ws));
  assert.ok(after.startsWith(before.replace(/\n*$/, '\n')), 'everything that was there is unchanged, in place');
  assert.match(after, /\nadapters:\n  confluence: \{ kind: skill, name: conf-export, path: adapters\/conf-export \}\n  rally: \{ use: own, todo: true \}\n  github-pr: \{ kind: cli, command: gh, approved_by: "Ada Example" \}\n$/);
  assert.equal(aik(['doctor', ws]).status, 0, 'the edited config still validates');
  // changing one entry leaves its neighbours and comments alone
  fs.writeFileSync(cfgPath(ws), after.replace('\n  rally:', '\n  # the team writes this one later\n  rally:'));
  await setAdapter(ws, 'rally', 'off', { env: ENV });
  const again = readFile(cfgPath(ws));
  assert.match(again, /  # the team writes this one later\n  rally: \{ enabled: false \}\n/);
  assert.match(again, /confluence: \{ kind: skill/);
});

test('set --personal writes only .aik/local.yaml (other keys kept), and the team file is not touched', async () => {
  const ws = initWs();
  const before = readFile(cfgPath(ws));
  write(path.join(ws, '.aik', 'local.yaml'), 'repo_paths:\n  pebble-api: /somewhere\n');
  await setAdapter(ws, 'onedrive', 'mcp:ms-365', { personal: true, env: ENV });
  await setAdapter(ws, 'transcript.zoom', 'own', { personal: true, env: ENV });
  assert.equal(readFile(cfgPath(ws)), before);
  const local = readFile(path.join(ws, '.aik', 'local.yaml'));
  assert.match(local, /pebble-api: \/somewhere/);
  assert.match(local, /onedrive:\n\s+kind: mcp\n\s+server: ms-365/);
  assert.equal(resolveAdapter(ws, 'onedrive', { env: ENV }).origin, 'personal');
  assert.equal(resolveAdapter(ws, 'transcript.zoom', { env: ENV }).provider.kind, 'own');
  // a later `ingest locate` keeps the personal choices
  const r = aik(['ingest', 'locate', 'pebble-api', ws], { cwd: ws });
  assert.match(readFile(path.join(ws, '.aik', 'local.yaml')), /onedrive:/, r.stdout + r.stderr);
});

test('set refuses what makes no sense: no automatic provider for a repo, a mismatched connector, flow-style blocks, bad values', async () => {
  const ws = initWs();
  await assert.rejects(() => setAdapter(ws, 'repo', 'mcp:x', { env: ENV }), /only manual, own or off/);
  await assert.rejects(() => setAdapter(ws, 'jira', 'manual', { env: ENV }), /not a source type/);
  await assert.rejects(() => setAdapter(ws, 'confluence', 'skill', { env: ENV }), /is not a value/);
  await assert.rejects(() => setAdapter(ws, 'confluence', 'cli:gh pr', { env: ENV }), /one program name/);
  await assert.rejects(() => setAdapter(ws, 'confluence', 'connector:ms-365', { env: ENV, yesInstall: ['confluence'] }), /is for onedrive/);
  await assert.rejects(() => setAdapter(ws, 'confluence', 'manual', { env: ENV, approvedBy: 'x' }), /goes with/);
  fs.appendFileSync(cfgPath(ws), '\nadapters: { rally: own }\n');
  await assert.rejects(() => setAdapter(ws, 'confluence', 'cli:gh', { env: ENV }), /one entry per line/);
});

test('set for an MCP server or command that is not here yet saves it and says so; write: true is called out', async () => {
  const ws = initWs();
  const r = await setAdapter(ws, 'onedrive', 'mcp:ms-365', { env: ENV });
  assert.match(r.lines.join('\n'), /not in \.cursor\/mcp\.json or ~\/\.cursor\/mcp\.json on this machine yet/);
  const r2 = await setAdapter(ws, 'github-pr', 'cli:definitely-not-installed-xyz', { env: ENV });
  assert.match(r2.lines.join('\n'), /not on PATH/);
  assert.match(adaptersOf(ws).stdout, /needs a server|is not in \.cursor\/mcp\.json/);
});

test('remove puts a type back to manual, only in the layer asked; set manual at team level removes the entry (the default is not written down)', async () => {
  const ws = initWs();
  await setAdapter(ws, 'rally', 'own', { env: ENV });
  await setAdapter(ws, 'rally', 'off', { env: ENV, personal: true });
  let r = removeAdapter(ws, 'rally', { env: ENV });
  assert.match(r.lines.join('\n'), /still off .*\.aik\/local\.yaml/);
  assert.doesNotMatch(readFile(cfgPath(ws)), /^ {2}rally:/m);
  removeAdapter(ws, 'rally', { env: ENV, personal: true });
  assert.equal(resolveAdapter(ws, 'rally', { env: ENV }).origin, 'default');
  await setAdapter(ws, 'rally', 'own', { env: ENV });
  await setAdapter(ws, 'rally', 'manual', { env: ENV });
  assert.doesNotMatch(readFile(cfgPath(ws)), /^adapters:/m, 'the block is gone when its last entry is');
  // personal manual is kept: it is how one person overrides the team
  await setAdapter(ws, 'confluence', 'cli:gh', { env: ENV });
  await setAdapter(ws, 'confluence', 'manual', { env: ENV, personal: true });
  const res = resolveAdapter(ws, 'confluence', { env: ENV });
  assert.deepEqual([res.provider.kind, res.origin], ['cli', 'team'], 'team beats personal unless break-glass on a required type');
  // transcript providers can be removed one at a time
  await setAdapter(ws, 'transcript', 'own', { env: ENV });
  await setAdapter(ws, 'transcript.zoom', 'cli:zoomdl', { env: ENV });
  assert.match(readFile(cfgPath(ws)), /transcript:\n    teams: \{ use: own, todo: true \}\n    zoom: \{ kind: cli, command: zoomdl \}/);
  removeAdapter(ws, 'transcript.zoom', { env: ENV });
  assert.match(readFile(cfgPath(ws)), /transcript:\n    teams: \{ use: own, todo: true \}\n/);
  assert.doesNotMatch(readFile(cfgPath(ws)), /zoomdl/);
});

test('editAdaptersBlock leaves a comment after the block, and a hand-written block with comments, where they were', () => {
  const text = 'a: 1\nadapters:\n  # why\n  rally: own\n  pdf: manual\n\n# next section\nb: 2\n';
  const out = editAdaptersBlock(text, 'confluence', { kind: 'cli', command: 'gh' });
  assert.equal(out, 'a: 1\nadapters:\n  # why\n  rally: own\n  pdf: manual\n  confluence: { kind: cli, command: gh }\n\n# next section\nb: 2\n');
  assert.equal(editAdaptersBlock(out, 'confluence', null), text);
});

test('aik adapters: the table, the TODO reminder, origin, JSON, and a clear error outside a workspace', async () => {
  const ws = initWs();
  await setAdapter(ws, 'rally', 'own', { env: ENV });
  await setAdapter(ws, 'transcript.zoom', 'off', { env: ENV, personal: true });
  const r = adaptersOf(ws);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^Source +Provider +Origin +Status/m);
  assert.match(r.stdout, /^confluence +manual +default +export the files, then aik ingest folder/m);
  assert.match(r.stdout, /^rally +own +team +TODO: your team plans its own adapter/m);
  assert.match(r.stdout, /^transcript\.zoom +off +personal +switched off/m);
  assert.match(r.stdout, /Reminder: rally is waiting for your team's own adapter/);
  const json = JSON.parse(aik(['adapters', '--json'], { cwd: ws }).stdout);
  assert.equal(json.rows.find((x) => x.key === 'rally').origin, 'team');
  assert.match(aik(['adapters', '--help'], { cwd: ws }).stdout, /^Usage:\n {2}aik adapters \[list\]/);
  const out = aik(['adapters'], { cwd: tmp(), env: { AIK_HOME: tmp('aik-empty-home-') } }); // no workspace recorded on the machine, so nothing to fall back on
  assert.equal(out.status, 1);
  assert.match(out.stderr, /not in one/);
  assert.equal(aik(['adapters', 'set', 'rally'], { cwd: ws }).status, 1);
  assert.equal(aik(['adapters', 'frobnicate'], { cwd: ws }).status, 1);
});

test('aik adapters set / remove work through the command, including --path and the dialect of its messages', () => {
  const ws = initWs();
  write(path.join(ws, '.cursor', 'skills', 'conf', 'SKILL.md'), '---\nname: conf\ndescription: x\nprovides: docs.fetch\n---\n');
  const r = aik(['adapters', 'set', 'confluence', 'skill:conf', '--path', '.cursor/skills/conf'], { cwd: ws });
  assert.equal(r.status, 0, r.stderr);
  assert.match(readFile(cfgPath(ws)), /confluence: \{ kind: skill, name: conf, path: \.cursor\/skills\/conf \}/);
  assert.match(aik(['adapters'], { cwd: ws }).stdout, /^confluence +skill:conf +team +skill conf/m);
  const bad = aik(['adapters', 'set', 'confluence', 'skill:conf', '--path', '.aik/x'], { cwd: ws });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /engine-owned|path/);
  assert.equal(aik(['adapters', 'remove', 'confluence'], { cwd: ws }).status, 0);
  assert.doesNotMatch(readFile(cfgPath(ws)), /^ {2}confluence:/m);
  // run directly, without the aik command, it names itself the other way
  const direct = path.join(ws, 'scripts', 'adapters.mjs');
  const d = spawnDirect(direct, ws, ['--help']);
  assert.match(d, /node scripts\/adapters\.mjs set <type> <value>/);
});

function spawnDirect(file, ws, args) {
  return spawnSync(process.execPath, [file, '--workspace', ws, ...args], { encoding: 'utf8', env: { ...process.env, AIK_CLI: '' } }).stdout;
}

// ---- status nudges, never switches ---------------------------------------------------------------------------------------------

test('status shows what is active and nudges about a provider that exists but was not chosen, without changing anything', async () => {
  const ws = initWs();
  const home = tmp('cursor-home-');
  write(path.join(home, 'mcp.json'), JSON.stringify({ mcpServers: { atlassian: { url: 'https://mcp.atlassian.com/v2/mcp' }, 'something-else': { command: 'x' } } }));
  const env = { AIK_CURSOR_HOME: home };
  const before = readFile(cfgPath(ws));
  let s = aik(['status'], { cwd: ws, env });
  assert.match(s.stdout, /Tip: an MCP server "atlassian" \(~\/\.cursor\/mcp\.json\) could bring confluence in automatically\. To use it: aik adapters set confluence mcp:atlassian \(nothing changes unless you run that\)/);
  assert.doesNotMatch(s.stdout, /something-else/);
  assert.doesNotMatch(s.stdout, /Adapters /, 'no adapter line while everything is manual');
  assert.equal(readFile(cfgPath(ws)), before);
  assert.ok(!fs.existsSync(path.join(ws, '.aik', 'local.yaml')) || !/adapters/.test(readFile(path.join(ws, '.aik', 'local.yaml'))));
  const lists = aik(['adapters'], { cwd: ws, env }).stdout;
  assert.match(lists, /Already on this machine \(nothing changes unless you choose it\):\n {2}confluence: mcp "atlassian"/);
  // once chosen, the nudge is gone and the choice is shown
  await setAdapter(ws, 'confluence', 'mcp:atlassian', { env: { ...ENV, AIK_CURSOR_HOME: home } });
  s = aik(['status'], { cwd: ws, env });
  assert.doesNotMatch(s.stdout, /Tip:/);
  assert.match(s.stdout, /Adapters {5}confluence: mcp:atlassian \(team\); aik adapters for details/);
  // a skill in the workspace that provides a capability is noticed too
  skill(ws, 'rally-pull', '[tickets.get]');
  assert.match(aik(['status'], { cwd: ws, env }).stdout, /Tip: a skill "rally-pull" \(adapters\/rally-pull\) could bring rally in automatically\. To use it: aik adapters set rally skill:rally-pull/);
  const det = describeAdapters(ws, { env: { AIK_CURSOR_HOME: home } });
  assert.deepEqual(det.nudges.map((n) => n.key), ['rally']);
});

test('status flags a chosen provider that does not work here (needs attention)', async () => {
  const ws = initWs();
  await setAdapter(ws, 'github-pr', 'cli:definitely-not-installed-xyz', { env: ENV });
  assert.match(aik(['status'], { cwd: ws }).stdout, /github-pr: cli:definitely-not-installed-xyz \(team, needs attention\)/);
});

test('parseValue covers the whole vocabulary', () => {
  assert.equal(parseValue('manual'), 'manual');
  assert.deepEqual(parseValue('own'), { use: 'own', todo: true });
  assert.deepEqual(parseValue('off'), { enabled: false });
  assert.deepEqual(parseValue('mcp:ms-365'), { kind: 'mcp', server: 'ms-365' });
  assert.deepEqual(parseValue('cli:gh'), { kind: 'cli', command: 'gh' });
  assert.deepEqual(parseValue('skill:a-b', { skillPath: 'x/y' }), { kind: 'skill', name: 'a-b', path: 'x/y' });
  for (const bad of ['', 'skill:', 'mcp:a b', 'cli:../x', 'skill:A', 'on', 'connector:x']) assert.throws(() => parseValue(bad), undefined, bad);
});
