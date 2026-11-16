// /aik-explore: the script that remembers where a person is and lists what is worth asking about, the CLI verb, what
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

test('explore is a verb, listed in help in the catch-up group, and the workspace carries the script and the skill', () => {
  const help = aik(['help']).stdout;
  assert.match(help, /CATCH UP[\s\S]*\/aik-explore[\s\S]*KEEP CURRENT/);
  const ws = initWs();
  for (const f of ['scripts/explore.mjs', 'scripts/lib/explore-state.mjs', '.aik/skills/explore/SKILL.md']) assert.ok(fs.existsSync(path.join(ws, f)), f);
  assert.match(ok(exp(ws, 'status')), /no role recorded yet, guided[\s\S]*No agenda yet\./);
  assert.match(ok(exp(ws, '--help')), /node scripts\/explore\.mjs|aik explore/);
  refused(exp(ws, 'nonsense'), /unknown command/);
});

test('the role is recorded once (onboarding does it), kept as typed, and a bad role or a long first task is refused', () => {
  const ws = initWs();
  assert.match(ok(exp(ws, 'role', 'solution-designer', '--first-task', 'Design the notification hand-off')), /Recorded role solution-designer and your first task/);
  assert.match(ok(exp(ws, 'status')), /role solution-designer, guided\n {2}First task: Design the notification hand-off/);
  assert.match(ok(exp(ws, 'role', 'data-analyst')), /not in roles: of aik\.config\.yaml/);
  assert.match(readFile(stateFile(ws)), /first_task: Design the notification hand-off/, 'a role change keeps the first task');
  refused(exp(ws, 'role', 'Solution Designer'), /not a role id/);
  refused(exp(ws, 'role', '../x'), /not a role id/);
  refused(exp(ws, 'role', 'qa', '--first-task', 'x'.repeat(LIMITS.firstTask + 1)), /limit is 200/);
  ok(exp(ws, 'mode', 'unattended'));
  refused(exp(ws, 'mode', 'loud'), /guided or unattended/);
});

test('with no sources registered it adds and lists nothing: there is nothing about this team to ask', () => {
  const ws = initWs();
  ok(exp(ws, 'role', 'developer'));
  refused(exp(ws, 'candidates'), /no sources are registered.*aik ingest folder/);
  refused(add(ws, 1), /no sources are registered/);
  assert.ok(!/q1/.test(readFile(stateFile(ws))));
});

test('candidates need a role, then list the gaps, findings and recent activity of THIS workspace, with lines to cite', () => {
  const ws = copyDemoWithClone();
  refused(exp(ws, 'candidates'), /no role recorded/);
  ok(exp(ws, 'role', 'solution-designer'));
  const out = ok(exp(ws, 'candidates'));
  assert.match(out, /Sources: 6 .*Orientation page: written\. Reading path: roles\/solution-designer\.md/);
  // the role guide's chunks, with what each page is now
  assert.match(out, /Boundaries and integrations -> kb\/system\/map\.md \(written\), kb\/system\/integrations\.md \(still a placeholder\)/);
  assert.match(out, /Data and contracts -> kb\/system\/data-and-contracts\.md \(does not exist yet\)/);
  assert.match(out, /kb\/decisions\/NNNN-<slug>\.md \(a page to create\)/);
  // placeholders, the one in the role's guide first
  assert.match(out, /kb\/system\/integrations\.md {2}\[in your guide\]/);
  // every open finding of the demo, by id
  for (let i = 1; i <= 7; i++) assert.match(out, new RegExp(`F-000${i}  `));
  assert.match(out, /F-0004  Design draft says kitchen tickets use a WebSocket/);
  // recent activity: the line number printed is the line of the normalized file that holds the text
  const m = /pebble-api L(\d+) commit: (.+)/.exec(out);
  assert.ok(m);
  assert.equal(readFile(path.join(ws, 'sources/normalized/pebble-api.md')).split('\n')[Number(m[1]) - 1].slice(2, 80), m[2].slice(0, 78));
  assert.match(out, /support-sync-2026-11-10 meeting: held 2026-11-10/);
  // what is already open is named so it is not filed again
  assert.match(out, /known gaps[\s\S]*#3 How are releases deployed\?/);
  // json for tools
  const j = JSON.parse(ok(exp(ws, 'candidates', '--json')));
  assert.equal(j.findings.length, 7);
  assert.equal(j.role, 'solution-designer');
  // another role reads its own guide
  assert.match(ok(exp(ws, 'candidates', '--role', 'qa')), /Test strategy as practised -> kb\/delivery\/test-strategy\.md \(does not exist yet\)/);
});

test('add: a question ends with ?, stays short, names something real in this team\'s material, and cannot repeat', () => {
  const ws = copyDemoWithClone();
  ok(exp(ws, 'role', 'developer'));
  const base = ['--topic', 'Boundaries', '--why', 'Draft and code disagree'];
  refused(exp(ws, 'add', ...base, '--ask', 'Tickets use a queue.', '--basis', 'F-0004'), /ends with a question mark/);
  refused(exp(ws, 'add', ...base, '--ask', `${'Why '.repeat(50)}?`, '--basis', 'F-0004'), /limit is 160/);
  refused(exp(ws, 'add', ...base, '--ask', 'Why a queue?'), /the basis .* is required/);
  refused(exp(ws, 'add', ...base, '--ask', 'Why a queue?', '--basis', 'F-0042'), /no such finding/);
  refused(exp(ws, 'add', ...base, '--ask', 'Why a queue?', '--basis', 'see kb/system/nothing.md'), /does not exist/);
  refused(exp(ws, 'add', ...base, '--ask', 'Why a queue?', '--basis', 'commit abc1234'), /no registered source mentions/);
  refused(exp(ws, 'add', ...base, '--ask', 'Why a queue?', '--basis', 'PR #77'), /no registered source mentions/);
  refused(exp(ws, 'add', ...base, '--ask', 'Why a queue?', '--basis', 'pull request #77'), /no registered source mentions/);
  ok(exp(ws, 'add', ...base, '--ask', 'Is open question #3 still open?', '--basis', 'row #3 of kb/open-questions.md')); // a bare #3 is not a pull request
  ok(exp(ws, 'mark', 'q1', 'skipped'));
  assert.match(ok(exp(ws, 'add', ...base, '--ask', 'Why a queue?', '--basis', 'F-0004 and commit 2d462c2')), /Added q2 \[Boundaries\]\. 1 waiting/);
  refused(exp(ws, 'add', ...base, '--ask', 'why a QUEUE?', '--basis', 'F-0004'), /already on the agenda/);
  refused(exp(ws, 'add', ...base, '--ask', 'Why?', '--basis', 'F-0004', '--from', 'q9'), /no question q9/);
  // where a question that two sources disagree on is marked covered: the finding itself, not a page that merely lists it
  ok(exp(ws, 'mark', 'q2', 'covered', '--page', 'findings/F-0004.md'));
  refused(exp(ws, 'mark', 'q2', 'covered', '--page', 'findings/../aik.config.yaml'), /page under kb\//);
  refused(exp(ws, 'mark', 'q2', 'covered', '--page', 'findings/F-0099.md'), /does not exist/);
});

test('the agenda stays on one screen: ten waiting, two more of the person\'s own, two follow-ups per question', () => {
  const ws = copyDemoWithClone();
  ok(exp(ws, 'role', 'developer'));
  for (let i = 1; i <= LIMITS.agenda; i++) ok(add(ws, i));
  refused(add(ws, 11), /10 questions are already waiting; 10 is what fits on a screen/);
  ok(add(ws, 11, ['--own']));
  ok(add(ws, 12, ['--own']));
  refused(add(ws, 13, ['--own']), /already waiting/);
  ok(add(ws, 'a', ['--from', 'q1']));
  ok(add(ws, 'b', ['--from', 'q1']));
  refused(add(ws, 'c', ['--from', 'q1']), /already has 2 follow-ups/);
  // skipping makes room, and a follow-up is asked right after its question
  ok(exp(ws, 'mark', 'q2', 'skipped'));
  refused(add(ws, 'room'), /already waiting/); // 11 are still waiting; skipping one is not yet enough for a proposed question
  const s = loadExplore(ws);
  assert.deepEqual(s.questions.slice(0, 3).map((q) => q.id), ['q1', 'q13', 'q14']);
  assert.equal(s.questions.filter((q) => q.own).length, 2);
  ok(exp(ws, 'mark', 'q3', 'skipped'));
  ok(exp(ws, 'mark', 'q4', 'skipped'));
  ok(add(ws, 'room'));
});

test('mark and move: covered points at a real kb page, never holds an answer, and the order is the agenda order', () => {
  const ws = copyDemoWithClone();
  ok(exp(ws, 'role', 'developer'));
  for (let i = 1; i <= 3; i++) ok(add(ws, i));
  refused(exp(ws, 'mark', 'q1', 'covered'), /needs --page/);
  refused(exp(ws, 'mark', 'q1', 'covered', '--page', 'kb/system/nothing.md'), /does not exist/);
  refused(exp(ws, 'mark', 'q1', 'covered', '--page', 'kb/../aik.config.yaml'), /page under kb\//);
  refused(exp(ws, 'mark', 'q1', 'covered', '--page', '/etc/passwd'), /page under kb\//);
  refused(exp(ws, 'mark', 'q9', 'skipped'), /no question q9/);
  refused(exp(ws, 'mark', 'q1', 'done'), /status is one of/);
  assert.match(ok(exp(ws, 'mark', 'q1', 'covered', '--page', 'kb/system/map.md')), /q1 covered -> kb\/system\/map\.md\. 1 covered, 0 not answered by the sources, 0 skipped, 2 still to ask/);
  ok(exp(ws, 'mark', 'q2', 'unanswered'));
  ok(exp(ws, 'mark', 'q3', 'skipped'));
  const out = ok(exp(ws, 'status'));
  assert.match(out, /3 questions: 1 covered, 1 the sources do not answer, 1 skipped, 0 still to ask/);
  assert.match(out, /Nothing left to ask in this agenda\./);
  ok(exp(ws, 'mark', 'q3', 'planned'));
  ok(exp(ws, 'move', 'q3', '1'));
  assert.deepEqual(loadExplore(ws).questions.map((q) => q.id), ['q3', 'q1', 'q2']);
  assert.match(ok(exp(ws, 'status')), /Next: q3 - /);
  refused(exp(ws, 'move', 'q3', '9'), /position is 1 to 3/);
  // only pointers are kept: no answer text anywhere in the file
  assert.doesNotMatch(readFile(stateFile(ws)), /answer:/);
  ok(exp(ws, 'reset'));
  assert.match(ok(exp(ws, 'status')), /role developer[\s\S]*No agenda yet\./);
});

test('the progress file round-trips awkward text and a hand edit that breaks it is reported, not misread', () => {
  const ws = copyDemoWithClone();
  const s = emptyState();
  s.role = 'qa';
  addQuestion(s, { topic: 'Why: "x"', ask: 'Is "yes" # really: true ünï?', why: 'it\'s: odd', basis: 'role guide: 1' });
  saveExplore(ws, s);
  const back = loadExplore(ws);
  assert.equal(back.questions[0].ask, 'Is "yes" # really: true ünï?');
  assert.equal(back.questions[0].topic, 'Why: "x"');
  assert.equal(back.questions[0].why, 'it\'s: odd');
  fs.writeFileSync(stateFile(ws), readFile(stateFile(ws)).replace('status: planned', 'status: maybe'));
  refused(exp(ws, 'status'), /state\.yaml: q1 has status "maybe"/);
  fs.writeFileSync(stateFile(ws), readFile(stateFile(ws)).replace('status: maybe', 'status: covered'));
  refused(exp(ws, 'status'), /q1 is covered but names no page/);
  // aik status does not trip over it either
  assert.equal(aik(['status'], { cwd: ws }).status, 0);
});

test('check: a digest over its word budget and a page that moved are both reported (exit 2)', () => {
  const ws = copyDemoWithClone();
  ok(exp(ws, 'role', 'developer'));
  assert.match(ok(exp(ws, 'check')), /No digest saved yet/);
  write(path.join(ws, '.aik/explore/digest.md'), 'word '.repeat(LIMITS.digestWords));
  assert.match(ok(exp(ws, 'check')), /350 words \(budget 350\)/);
  write(path.join(ws, '.aik/explore/digest.md'), 'word '.repeat(LIMITS.digestWords + 1));
  const r = exp(ws, 'check');
  assert.equal(r.status, 2);
  assert.match(r.stdout, /351 words; the budget is 350/);
  fs.rmSync(path.join(ws, '.aik/explore/digest.md'));
  ok(add(ws, 1));
  ok(exp(ws, 'mark', 'q1', 'covered', '--page', 'kb/system/map.md'));
  fs.renameSync(path.join(ws, 'kb/system/map.md'), path.join(ws, 'kb/system/map2.md'));
  const moved = exp(ws, 'check');
  assert.equal(moved.status, 2);
  assert.match(moved.stdout, /q1: kb\/system\/map\.md no longer exists/);
});

// ---- aik status ----------------------------------------------------------------------------------------------------

const status = (ws) => ok(aik(['status'], { cwd: ws }));

test('status suggests /aik-explore only once sources AND an orientation exist, and nothing is stale', () => {
  const ws = initWs();
  assert.doesNotMatch(status(ws), /aik-explore/, 'nothing brought in');
  write(path.join(ws, 'sources', 'exports', 'design.md'), '# Design\n\nThe service has a queue.\n');
  assert.doesNotMatch(status(ws), /aik-explore/, 'material waiting to be imported');
  ok(aik(['ingest', 'folder'], { cwd: ws }));
  assert.doesNotMatch(status(ws), /aik-explore/, 'sources, but no page written');
  assert.match(status(ws), /Next, in Cursor chat \(not the terminal\): \/aik-onboard/);
  // a page is written but the orientation is still a placeholder: onboarding, not explore
  write(path.join(ws, 'kb', 'glossary.md'), '---\ntitle: Glossary\nsummary: Terms.\nroles: [all]\nkind: reference\n---\n\n# Glossary\n\nA term.\n');
  assert.doesNotMatch(status(ws), /aik-explore/);
  assert.match(status(ws), /orientation page is still a placeholder/);
});

test('status on the demo with its clone: refresh comes first; once nothing is stale, explore is the next step', () => {
  const ws = copyDemoWithClone();
  assert.match(status(ws), /Next: aik sync/);
  assert.doesNotMatch(status(ws), /Next, in Cursor chat \(not the terminal\): \/aik-explore/);
  // make the one stale page current
  const clone = readFile(path.join(ws, '.aik', 'local.yaml')).match(/pebble-api: (.+)/)[1].trim();
  const sha = spawnSync('git', ['-C', clone, 'rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const flow = path.join(ws, 'kb', 'flows', 'place-order.md');
  fs.writeFileSync(flow, readFile(flow).replace(/commit: [0-9a-f]{7,}/, `commit: ${sha}`));
  let r = status(ws);
  assert.match(r, /You are here: Pages exist and nothing is out of date\./);
  assert.match(r, /Next, in Cursor chat \(not the terminal\): \/aik-explore\n {2}Not sure what to ask\?/);
  assert.doesNotMatch(r, /Explore {6}/, 'no progress line before anyone started');
  // onboarding recorded a role, nothing more: still not started
  ok(exp(ws, 'role', 'solution-designer'));
  assert.match(status(ws), /Next, in Cursor chat \(not the terminal\): \/aik-explore/);
  // an agenda is under way
  for (let i = 1; i <= 4; i++) ok(add(ws, i));
  ok(exp(ws, 'mark', 'q1', 'covered', '--page', 'kb/system/map.md'));
  ok(exp(ws, 'mark', 'q2', 'unanswered'));
  r = status(ws);
  assert.match(r, /Explore {6}2 of 4 questions dealt with \(yours, not shared\)/);
  assert.match(r, /You are here: You are partway through \/aik-explore: 2 of 4 questions dealt with\./);
  assert.match(r, /Next, in Cursor chat \(not the terminal\): \/aik-explore\n {2}It picks up where you left off\./);
  // finished: back to the reading path and /aik-ask
  ok(exp(ws, 'mark', 'q3', 'skipped'));
  ok(exp(ws, 'mark', 'q4', 'skipped'));
  r = status(ws);
  assert.doesNotMatch(r, /Next, in Cursor chat \(not the terminal\): \/aik-explore/);
  assert.match(r, /Next: open roles\/<your role>\.md/);
});

test('status stays read-only: it never creates the progress file', () => {
  const ws = copyDemoWithClone();
  status(ws);
  assert.ok(!fs.existsSync(path.join(ws, '.aik', 'explore')));
});

// ---- the progress file stays out of git --------------------------------------------------------------------------------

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
  assert.equal(JSON.parse(ok(exp(ws, 'candidates', '--json'))).readingPaths['product-owner'], 'roles/product-owner.md');
  ok(exp(ws, 'role', 'stakeholder'));
  assert.match(ok(exp(ws, 'candidates')), /stakeholder: 1\. Orientation and vocabulary|Orientation and vocabulary/);
  assert.ok(fs.existsSync(path.join(ws, 'roles/stakeholder.md')));
  assert.equal(JSON.parse(ok(exp(ws, 'candidates', '--json'))).readingPaths['stakeholder'], 'roles/stakeholder.md');
});
