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

const status = (ws) => ok(aikVerb('status', [], { cwd: ws }));

test('status suggests /aik-explore only once sources AND an orientation exist, and nothing is stale', () => {
  const ws = initWs();
  assert.doesNotMatch(status(ws), /aik-explore/, 'nothing brought in');
  write(path.join(ws, 'sources', 'exports', 'design.md'), '# Design\n\nThe service has a queue.\n');
  assert.doesNotMatch(status(ws), /aik-explore/, 'material waiting to be imported');
  ok(aikVerb('ingest', ['folder'], { cwd: ws }));
  assert.doesNotMatch(status(ws), /aik-explore/, 'sources, but no page written');
  assert.match(status(ws), /Next, in Cursor chat \(not the terminal\): \/aik-onboard/);
  // a page is written but the orientation is still a placeholder: onboarding, not explore
  write(path.join(ws, 'kb', 'glossary.md'), '---\ntitle: Glossary\nsummary: Terms.\nroles: [all]\nkind: reference\n---\n\n# Glossary\n\nA term.\n');
  assert.doesNotMatch(status(ws), /aik-explore/);
  assert.match(status(ws), /orientation page is still a placeholder/);
});

test('status on the demo with its clone: refresh comes first; once nothing is stale, explore is the next step', () => {
  const ws = copyDemoWithClone();
  status(ws);
  assert.ok(!fs.existsSync(path.join(ws, '.aik', 'explore')), 'status alone must not create explore state');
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
  // finished: back to the orientation and /aik-ask (there is no per-role reading path to open)
  ok(exp(ws, 'mark', 'q3', 'skipped'));
  ok(exp(ws, 'mark', 'q4', 'skipped'));
  r = status(ws);
  assert.doesNotMatch(r, /Next, in Cursor chat \(not the terminal\): \/aik-explore/);
  assert.match(r, /Next: read kb\/orientation\.md/);
  assert.doesNotMatch(r, /roles\//);
});


