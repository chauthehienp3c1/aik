// `aik status` suggests and when, that the progress file never reaches git, and that upgrade delivers the skill to an
// existing workspace without touching what the team owns. (The skill itself is instructions for an agent: see docs/status.md
// for what was and was not run with one.)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { aik, node, tmp, write, readFile, copyDemo, copyDemoWithClone, ROOT, pebbleClone } from './helpers.mjs';
import { upgradeWorkspace } from '../src/upgrade.mjs';
import { loadExplore, saveExplore, emptyState, addQuestion, LIMITS } from '../engine/scripts/lib/explore-state.mjs';

const GIT_ENV = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' };
const git = (cwd, ...args) => spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });

function initWs(name = 'team-x') {
  const dir = path.join(tmp(), name);
  const r = aik(['init', name, dir, '--team', 'Team X']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return dir;
}
const exp = (ws, ...args) => aik(['explore', ...args], { cwd: ws });
const ok = (r, what = '') => { assert.equal(r.status, 0, `${what}\n${r.stdout}${r.stderr}`); return r.stdout; };
const refused = (r, re) => { assert.equal(r.status, 1, r.stdout + r.stderr); assert.match(r.stderr, re); };
const add = (ws, n, extra = []) => exp(ws, 'add', '--topic', 'Boundaries', '--ask', `Why does the queue exist ${n}?`, '--why', 'The draft and the code disagree', '--basis', 'F-0004', ...extra);
const stateFile = (ws) => path.join(ws, '.aik', 'explore', 'state.yaml');
const lockOf = (ws) => JSON.parse(readFile(path.join(ws, '.aik/engine.lock.json')));

// ---- the verb and the script ----------------------------------------------------------------------------------------


test('a new workspace ignores the progress folder: git never offers it', () => {
  const ws = initWs();
  assert.match(readFile(path.join(ws, '.gitignore')), /^\.aik\/explore\/$/m);
  ok(exp(ws, 'role', 'developer', '--first-task', 'Fix the retry'));
  write(path.join(ws, '.aik/explore/digest.md'), 'a digest\n');
  assert.ok(fs.existsSync(stateFile(ws)));
  assert.equal(git(ws, 'check-ignore', '-q', '.aik/explore/state.yaml').status, 0);
  assert.doesNotMatch(git(ws, 'status', '--porcelain', '--untracked-files=all').stdout, /\.aik\/explore/);
  git(ws, 'add', '-A');
  assert.doesNotMatch(git(ws, 'ls-files').stdout, /\.aik\/explore\//);
});

test('a workspace made before 0.7.0 does not list it in .gitignore: the clone ignores it itself, once, and .gitignore stays the team\'s', () => {
  const ws = initWs();
  const gi = readFile(path.join(ws, '.gitignore')).replace(/# Where one person[^\n]*\n\.aik\/explore\/\n\n/, '');
  assert.doesNotMatch(gi, /explore/);
  fs.writeFileSync(path.join(ws, '.gitignore'), gi);
  const r = exp(ws, 'role', 'developer');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /your \.gitignore does not list \.aik\/explore\/, so this clone now ignores it/);
  assert.equal(readFile(path.join(ws, '.gitignore')), gi, 'the team\'s .gitignore is untouched');
  assert.equal(git(ws, 'check-ignore', '-q', '.aik/explore/state.yaml').status, 0);
  assert.doesNotMatch(git(ws, 'status', '--porcelain', '--untracked-files=all').stdout, /\.aik\/explore/);
  ok(exp(ws, 'mode', 'unattended'));
  const exclude = readFile(path.join(ws, '.git', 'info', 'exclude'));
  assert.equal(exclude.split('\n').filter((l) => l === '/.aik/explore/').length, 1, 'added once');
});

test('without git (init --no-git) there is nothing to commit and nothing to guard', () => {
  const dir = path.join(tmp(), 'nogit');
  ok(aik(['init', 'nogit', dir, '--team', 'No Git', '--no-git']));
  assert.equal(exp(dir, 'role', 'qa').status, 0);
  assert.ok(fs.existsSync(stateFile(dir)));
});

// ---- upgrade -----------------------------------------------------------------------------------------------------------

test('upgrading a 0.6.1 workspace delivers explore, leaves team content alone, migrates schema 3 to 4', async () => {
  const ws = initWs();
  // make it look like a workspace from before 0.7.0: none of the new engine files, none in the lock, no gitignore line
  const gone = ['.aik/skills/explore/SKILL.md', 'scripts/explore.mjs', 'scripts/lib/explore-state.mjs'];
  for (const f of gone) fs.rmSync(path.join(ws, f));
  fs.rmdirSync(path.join(ws, '.aik/skills/explore'));
  const lock = lockOf(ws);
  for (const f of gone) delete lock.files[f];
  fs.writeFileSync(path.join(ws, '.aik/engine.lock.json'), JSON.stringify(lock, null, 2) + '\n');
  // the team's own content, edited
  const team = {
    'kb/orientation.md': '---\ntitle: Orientation\nsummary: Mine.\nroles: [all]\nkind: overview\n---\n\n# Orientation\n\nTEAM EDIT\n',
    'roles/developer.md': '# Developer\n\nTEAM ROLE EDIT\n',
    '.gitignore': 'node_modules/\nsources/exports/*\n.aik/local.yaml\n',
    'CHANGELOG.md': '# Changelog\n\nTEAM CHANGELOG\n',
    'work/README.md': 'TEAM WORK\n',
  };
  for (const [f, text] of Object.entries(team)) write(path.join(ws, f), text);
  const cfgBefore = readFile(path.join(ws, 'aik.config.yaml'));
  // a person's progress file (git-ignored) is not the engine's either
  write(path.join(ws, '.aik/explore/state.yaml'), '# mine\nrole: developer\n');

  fs.writeFileSync(path.join(ws, 'aik.config.yaml'), cfgBefore
    .replace(/engine_version: "[^"]+"/, 'engine_version: "0.6.1"')
    .replace(/schema_version: \d+/, 'schema_version: 3'));
  const old = lockOf(ws);
  old.engine_version = '0.6.1';
  old.schema_version = 3;
  fs.writeFileSync(path.join(ws, '.aik/engine.lock.json'), JSON.stringify(old, null, 2) + '\n');
  write(path.join(ws, 'sources/manifest.yaml'), readFile(path.join(ws, 'sources/manifest.yaml')).replace(/schema_version: \d+/, 'schema_version: 3'));

  const logs = [];
  const r = await upgradeWorkspace(ws, { log: (m) => logs.push(m) });
  assert.equal(r.applied, true);
  assert.match(logs.join('\n'), /schema 3 -> 4/);
  assert.deepEqual(r.plan.add.sort(), [...gone].sort());
  for (const f of gone) assert.ok(fs.existsSync(path.join(ws, f)), f);
  assert.ok(Object.keys(lockOf(ws).files).includes('.aik/skills/explore/SKILL.md'));
  // (the one thing every upgrade does to a page is refresh its generated review banner; the team's words are untouched)
  const unbannered = (s) => s.replace(/<!-- aik:status[\s\S]*?<!-- \/aik:status -->\n\n?/, '');
  for (const [f, text] of Object.entries(team)) {
    const got = readFile(path.join(ws, f));
    if (f === '.gitignore') { assert.ok(got.startsWith(text), '.gitignore keeps the team lines; migration may append'); continue; }
    assert.equal(unbannered(got), unbannered(text), `${f} is the team's and was not touched`);
  }
  const cfgAfter = readFile(path.join(ws, 'aik.config.yaml'));
  assert.match(cfgAfter, /schema_version: 4/);
  assert.ok(cfgAfter.includes('workspace: team-x'), 'workspace id unchanged');
  assert.match(cfgAfter, /# adapters_policy:/, 'migration adds schema-4 defaults as comments only');
  assert.equal(readFile(stateFile(ws)), '# mine\nrole: developer\n');
  assert.equal(fs.existsSync(path.join(ws, '.aik/backup')), false, 'nothing of the team\'s was edited, so nothing needed a backup');
  assert.equal(aik(['upgrade', ws, '--check']).status, 0);
  assert.equal(aik(['doctor', ws, '--skip-tools']).status, 0);
  // and the new verb works in the upgraded workspace, with the person's progress file guarded in this clone
  const s = exp(ws, 'role', 'developer');
  assert.equal(s.status, 0, s.stderr);
  assert.equal(git(ws, 'check-ignore', '-q', '.aik/explore/state.yaml').status, 0);
});

// ---- several roles --------------------------------------------------------------------------------------------------------

test('a person can have several roles: recorded in order once each, the first is the main one, one role writes the file it always did', () => {
  const ws = copyDemoWithClone();
  const one = ok(exp(ws, 'role', 'developer'));
  assert.match(one, /Recorded role developer for \/aik-explore/);
  assert.doesNotMatch(readFile(stateFile(ws)), /^roles:/m, 'one role: the file has only `role`, as before');
  const many = ok(exp(ws, 'role', 'developer', 'solution-designer', 'tech-lead', 'developer', '--first-task', 'Own the ticket flow'));
  assert.match(many, /Recorded roles developer \+ solution-designer \+ tech-lead and your first task/);
  assert.match(ok(exp(ws, 'status')), /roles developer \+ solution-designer \+ tech-lead, guided\n {2}First task: Own the ticket flow/);
  const state = loadExplore(ws);
  assert.equal(state.role, 'developer');
  assert.deepEqual(state.roles, ['developer', 'solution-designer', 'tech-lead']);
  assert.deepEqual(JSON.parse(ok(exp(ws, 'status', '--json'))).roles, ['developer', 'solution-designer', 'tech-lead']);
  refused(exp(ws, 'role', 'developer', 'Not A Role'), /"Not A Role" is not a role id/);
  assert.deepEqual(loadExplore(ws).roles, ['developer', 'solution-designer', 'tech-lead'], 'a refused call changes nothing');
  refused(exp(ws, 'role'), /role takes one or more role ids/);
  // back to one
  ok(exp(ws, 'role', 'qa'));
  assert.deepEqual(loadExplore(ws).roles, ['qa']);
  assert.match(ok(exp(ws, 'status')), /role qa, guided/);
});

test('a progress file from an engine that knew one role still loads, and the role becomes the list', () => {
  const ws = copyDemoWithClone();
  write(stateFile(ws), 'version: 1\nrole: solution-designer\nmode: guided\nstarted: 2026-11-01\nupdated: 2026-11-01\nquestions: []\n');
  const s = loadExplore(ws);
  assert.equal(s.role, 'solution-designer');
  assert.deepEqual(s.roles, ['solution-designer']);
  assert.match(ok(exp(ws, 'status')), /role solution-designer, guided/);
  assert.match(ok(exp(ws, 'candidates')), /for a solution-designer/);
});

test('candidates for several roles take each role\'s guide, label the chunks, list a shared page once, and --role a,b overrides', () => {
  const ws = copyDemoWithClone();
  ok(exp(ws, 'role', 'solution-designer', 'tech-lead', 'engineering-manager'));
  const c = JSON.parse(ok(exp(ws, 'candidates', '--json')));
  assert.equal(c.role, 'solution-designer');
  assert.deepEqual(c.roles, ['solution-designer', 'tech-lead', 'engineering-manager']);
  assert.deepEqual([...new Set(c.guide.chunks.map((x) => x.role))], ['solution-designer', 'tech-lead', 'engineering-manager']);
  assert.equal(c.readingPaths['solution-designer'], 'roles/solution-designer.md');
  assert.equal(c.readingPaths['engineering-manager'], null, 'no reading path yet for a role the workspace has not met');
  const paths = c.placeholders.map((p) => p.path);
  assert.equal(new Set(paths).size, paths.length, 'a page two roles need is listed once');
  const out = ok(exp(ws, 'candidates'));
  assert.match(out, /for a person who is solution-designer \+ tech-lead \+ engineering-manager/);
  assert.match(out, /No reading path for engineering-manager yet\./);
  assert.match(out, /\n {3}tech-lead: 1\. Architecture and boundaries/);
  assert.match(out, /\n {3}engineering-manager: 1\. What the team owns and who to ask/);
  const only = JSON.parse(ok(exp(ws, 'candidates', '--role', 'qa,designer', '--json')));
  assert.deepEqual(only.roles, ['qa', 'designer']);
  assert.deepEqual(JSON.parse(ok(exp(ws, 'candidates', '--role', 'developer', '--json'))).roles, ['developer']);
});

test('product-owner and stakeholder roles record, expose guide chunks, and resolve reading paths on a new workspace', () => {
  const ws = initWs();
  write(path.join(ws, 'sources/manifest.yaml'), 'schema_version: 2\nsources:\n  - id: stub\n    type: markdown\n    location: stub.md\n    trust: human-docs\n    fetched: 2026-11-16\n');
  write(path.join(ws, 'sources/normalized/stub.md'), '# stub\n\nPlaceholder for explore.\n');
  assert.match(ok(exp(ws, 'role', 'product-owner', '--first-task', 'Prioritise the checkout epic')), /Recorded role product-owner/);
  assert.match(ok(exp(ws, 'candidates')), /for a product-owner/);
  assert.match(ok(exp(ws, 'candidates')), /product-owner: 1\. Backlog and priorities|Backlog and priorities as sources state them/);
  assert.ok(fs.existsSync(path.join(ws, 'roles/product-owner.md')));
  ok(exp(ws, 'role', 'stakeholder'));
  assert.match(ok(exp(ws, 'candidates')), /stakeholder: 1\. Orientation and vocabulary|Orientation and vocabulary/);
  assert.ok(fs.existsSync(path.join(ws, 'roles/stakeholder.md')));
});
