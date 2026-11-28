// `aik status` suggests and when, that the progress file never reaches git, and that upgrade delivers the skill to an
// existing workspace without touching what the team owns. (The skill itself is instructions for an agent: see docs/status.md
// for what was and was not run with one.)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { aik, node, tmp, write, readFile, copyDemo, copyDemoWithClone, ROOT, pebbleClone, initWorkspaceCopy } from './helpers.mjs';
import { aikVerb } from './helpers-verb.mjs';
import { upgradeWorkspace } from '../src/upgrade.mjs';
import { loadExplore, saveExplore, emptyState, addQuestion, LIMITS } from '../engine/scripts/lib/explore-state.mjs';

const GIT_ENV = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' };
const git = (cwd, ...args) => spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });

function initWs(name = 'team-x') {
  const dir = path.join(tmp(), name);
  const r = initWorkspaceCopy(name, dir, ['--team', 'Team X']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return dir;
}
const exp = (ws, ...args) => aikVerb('explore', args, { cwd: ws });
const ok = (r, what = '') => { assert.equal(r.status, 0, `${what}\n${r.stdout}${r.stderr}`); return r.stdout; };
const refused = (r, re) => { assert.equal(r.status, 1, r.stdout + r.stderr); assert.match(r.stderr, re); };
const add = (ws, n, extra = []) => exp(ws, 'add', '--topic', 'Boundaries', '--ask', `Why does the queue exist ${n}?`, '--why', 'The draft and the code disagree', '--basis', 'F-0004', ...extra);
const stateFile = (ws) => path.join(ws, '.aik', 'explore', 'state.yaml');
const lockOf = (ws) => JSON.parse(readFile(path.join(ws, '.aik/engine.lock.json')));

// ---- the verb and the script ----------------------------------------------------------------------------------------


test('explore is a verb, listed in help with the advanced Cursor names, and the workspace carries the script and the skill', () => {
  const help = aik(['help']).stdout;
  assert.match(help, /ADVANCED CURSOR[\s\S]*\/aik-explore[\s\S]*TERMINAL ON WORKSPACE/);
  const ws = initWs();
  for (const f of ['scripts/explore.mjs', 'scripts/lib/explore-state.mjs', '.aik/skills/explore/SKILL.md']) assert.ok(fs.existsSync(path.join(ws, f)), f);
  assert.match(ok(aik(['explore', 'status'], { cwd: ws })), /no role recorded yet, guided[\s\S]*No agenda yet\./);
  assert.match(ok(exp(ws, '--help')), /node scripts\/explore\.mjs|aik explore/);
  refused(exp(ws, 'nonsense'), /unknown command/);
});

test('the role is recorded once (onboarding does it) as free text in the person\'s words; an old role id still works; a long role or first task is refused', () => {
  const ws = initWs();
  assert.match(ok(exp(ws, 'role', 'solution-designer', '--first-task', 'Design the notification hand-off')), /Recorded role solution-designer and your first task/);
  assert.match(ok(exp(ws, 'status')), /role solution-designer, guided\n {2}First task: Design the notification hand-off/);
  // a persona that is in no config list: recorded as typed, and nothing says it must be added anywhere
  const out = ok(exp(ws, 'role', 'Plant supervisor, night shift (packaging line)'));
  assert.match(out, /Recorded role Plant supervisor, night shift \(packaging line\) for \/aik-explore/);
  assert.doesNotMatch(out, /roles:|aik\.config|roles\//);
  assert.match(ok(exp(ws, 'status')), /role Plant supervisor, night shift \(packaging line\), guided/);
  assert.match(readFile(stateFile(ws)), /first_task: Design the notification hand-off/, 'a role change keeps the first task');
  assert.equal(loadExplore(ws).role, 'Plant supervisor, night shift (packaging line)');
  refused(exp(ws, 'role', 'x'.repeat(LIMITS.role + 1)), /limit is 120/);
  refused(exp(ws, 'role'), /role takes one or more roles/);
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

test('candidates list the gaps, findings and recent activity of THIS workspace, with lines to cite, for a free-text persona or none at all', () => {
  const ws = copyDemoWithClone();
  const none = ok(exp(ws, 'candidates'));
  assert.match(none, /for this person \(no role recorded: infer it from what they say and the material, say it in one line\)/);
  ok(exp(ws, 'role', 'solution designer who owns the kitchen hand-off'));
  const out = ok(exp(ws, 'candidates'));
  assert.match(out, /for a person who is solution designer who owns the kitchen hand-off/);
  assert.match(out, /Sources: 6 .*Orientation page: written\./);
  // no reading-path file and no per-role guide chunks: the engine looks up neither
  assert.doesNotMatch(out, /Reading path|roles\/|its guide|\[in your guide\]/);
  // placeholders are listed
  assert.match(out, /Pages that are still placeholders[^\n]*: \d+\n[\s\S]*kb\/system\/integrations\.md/);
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
  assert.equal(j.role, 'solution designer who owns the kitchen hand-off');
  assert.equal(j.guide, undefined);
  assert.equal(j.readingPaths, undefined);
  // --role overrides the recorded persona with free text too
  assert.match(ok(exp(ws, 'candidates', '--role', 'qa')), /for a person who is qa /);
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

