// `aik status` suggests and when, that the progress file never reaches git, and that upgrade delivers the skill to an
// existing workspace without touching what the team owns. (The skill itself is instructions for an agent: see docs/status.md
// for what was and was not run with one.)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { node, tmp, write, readFile, copyDemo, copyDemoWithClone, ROOT, pebbleClone, initWorkspaceCopy } from './helpers.mjs';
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
  assert.equal(aikVerb('status', [], { cwd: ws }).status, 0);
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

const status = (ws) => ok(aikVerb('status', [], { cwd: ws }));

