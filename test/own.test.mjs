// Ownership notes (scripts/own.mjs, lib/own.mjs): recording, where a note is kept, resolving what a person types, the three
// target kinds, signing, and lint. Every rule is shown by a planted fault so a rule that stopped working fails here.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { copyDemo, copyDemoWithClone, pebbleClone, script, node, tmp, write, edit, readFile, codesOf, ROOT } from './helpers.mjs';
import { recordApproval } from '../engine/scripts/work.mjs';
import {
  recordNote, parseTarget, signNote, noteState, resolveInput, validateInput, renderNote, parseNote, noteHash, setPlacement, placement,
  ownershipPolicy, isExpected, listNotes, writeIndex, lineOf, parseRemote,
} from '../engine/scripts/lib/own.mjs';
import { loadConfig } from '../engine/scripts/lib/workspace.mjs';

const OWN = (ws, args, opts = {}) => node([path.join(ws, 'scripts', 'own.mjs'), '--workspace', ws, ...args], opts);
const LINT = (ws, extra = []) => script(ws, 'lint-work.mjs', extra);
const SYNC = (ws) => script(ws, 'sync-status.mjs');
const STORY = 'work/PEB-42/story.md';
const Q1 = 'Order status changes are still recorded immediately; only the text is held.';
const Q2 = 'If the sending job restarts before 07:00, a held text is still sent exactly once.';
const Q3 = 'A text due between 22:00 and 07:00 local time is held until 07:00.';

const storyInput = (over = {}) => ({
  target: STORY,
  owner: 'priya',
  items: [
    { type: 'choice', focus: 'boundary', question: 'Which of these is out of scope for this story?', options: ['Holding the text until 07:00', 'Recording order status changes', 'Sending the 12:00 text at once'], expected: 2, answer: 2, quote: Q1 },
    { type: 'choice', focus: 'criterion edge', question: 'What must happen if the sending job restarts before 07:00?', options: ['The held text is sent exactly once', 'The held text is dropped', 'The held text is sent twice'], expected: 1, answer: 1, quote: Q2 },
    { type: 'words', focus: 'explain', question: 'What would you check first if this turned out wrong after handover?', answer: 'The queue that holds the text overnight.', quote: Q3 },
  ],
  ...over,
});
const withItem = (i, patch, over = {}) => { const x = storyInput(over); x.items[i] = { ...x.items[i], ...patch }; return x; };

const git = (cwd, ...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], {
  cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' },
}).trim();

const PRP_REL = 'sdlc/epics/E-12/features/F-3/prp.md';
const PRP_A = 'Customer texts are held between 22:00 and 07:00 in the =customer=s local time.'.replace(/=/g, "'");
const PRP_B = 'A held text must be sent exactly once, even if the sending job restarts.';

/** A private copy of the pebble-api clone with a deep PRP document committed on main (the shared clone is never changed). */
function docClone() {
  const dir = path.join(tmp('doc-clone-'), 'pebble-api');
  fs.cpSync(pebbleClone(), dir, { recursive: true });
  write(path.join(dir, PRP_REL), `# Quiet hours PRP\n\n## Decision\n\n${PRP_A}\n\n## Risk\n\n${PRP_B}\n`);
  write(path.join(dir, 'docs', 'design.md'), '# Design\n\nThe design note says the queue is drained at 07:00 local time.\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'add docs');
  return dir;
}

/** The demo workspace with a doc clone registered as pebble-api. */
function wsWithDocClone(extraLocal = '') {
  const ws = copyDemo();
  const clone = docClone();
  write(path.join(ws, '.aik', 'local.yaml'), `repo_paths:\n  pebble-api: ${clone}\n${extraLocal}`);
  return { ws, clone };
}

const prpInput = (over = {}) => ({
  target: `pebble-api:${PRP_REL}`,
  owner: 'Ada Example',
  items: [
    { type: 'choice', focus: 'decision', question: 'When are customer texts held?', options: ['Between 22:00 and 07:00 local', 'Between 20:00 and 06:00 local', 'Only on weekends'], expected: 1, answer: 1, quote: PRP_A },
    { type: 'words', focus: 'risk', question: 'What would you check first if this turned out wrong after handover?', answer: 'The job restart path.', quote: PRP_B },
  ],
  ...over,
});

const localYaml = (ws) => readFile(path.join(ws, '.aik', 'local.yaml'));
const noteFiles = (root) => (fs.existsSync(path.join(root, 'ownership')) ? fs.readdirSync(path.join(root, 'ownership'), { recursive: true }).filter((f) => f.endsWith('.md')) : []);
const fromFile = (ws, obj) => { const f = path.join(ws, '.aik', 'verify', 'own-input.json'); write(f, JSON.stringify(obj)); return f; };

// --- recording ------------------------------------------------------------------------------------------

test('record writes the note beside the workspace artifact, regenerates the index, and lint has no errors', () => {
  const ws = copyDemoWithClone();
  const r = OWN(ws, ['record', '--from', fromFile(ws, storyInput())]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const file = path.join(ws, 'ownership', 'work', 'PEB-42', 'story.md');
  assert.ok(r.stdout.includes(file), 'prints the full path it wrote');
  assert.match(r.stdout, /3 answers, 1 not sure|3 answers, 0 not sure/);
  const text = readFile(file);
  assert.match(text, /^target: work\/PEB-42\/story\.md$/m);
  assert.match(text, /^target_type: work$/m);
  assert.match(text, /\*\*The artifact says\*\* \(work\/PEB-42\/story\.md L\d+\): "Order status changes/);
  assert.doesNotMatch(text, /^signed:/m, 'an agent never signs');
  assert.match(readFile(path.join(ws, 'ownership', 'index.md')), /work\/PEB-42\/story\.md/);
  assert.match(readFile(path.join(ws, STORY)), /Ownership note recorded on \d{4}-\d{2}-\d{2}, \*\*not signed by priya\.\*\*/);
  const l = LINT(ws, ['--require-checked']);
  assert.equal(l.status, 0, l.stdout);
  assert.ok(codesOf(l).includes('ownership-unsigned'));
  assert.ok(!codesOf(l).some((c) => ['ownership-schema', 'ownership-index-stale', 'status-banner-stale'].includes(c)), l.stdout);
});

test('the line number in the note is the line of the target file, found by the script', () => {
  const ws = copyDemoWithClone();
  const line = readFile(path.join(ws, STORY)).split('\n').findIndex((l) => l.includes('Order status changes are still recorded')) + 1;
  assert.ok(line > 1);
  const r = recordNote(ws, storyInput());
  assert.deepEqual(r.problems, []);
  assert.match(readFile(r.abs), new RegExp(`\\(work/PEB-42/story\\.md L${line}\\): "Order status`));
  assert.equal(lineOf('a\n\nsome   words\nhere and more', 'some words here'), 3);
});

test('record refuses, and writes nothing anywhere, for each fault in what the skill wrote', () => {
  const ws = copyDemoWithClone();
  const fakeToken = `ghp_${'a1B2c3D4e5'.repeat(4)}`;
  const faults = [
    ['a quote that is not in the target', withItem(0, { quote: 'Order status changes are never recorded at all, ever.' }), /does not appear word for word/],
    ['a quote that is too short', withItem(0, { quote: 'only held' }), /at least 20/],
    ['fewer than two items', storyInput({ items: storyInput().items.slice(2) }), /ask 2 to 5/],
    ['no words item', storyInput({ items: storyInput().items.slice(0, 2) }), /exactly one item must be "words"/],
    ['two words items', storyInput({ items: [storyInput().items[2], storyInput().items[2], storyInput().items[0]] }), /exactly one item must be "words"/],
    ['duplicate options', withItem(0, { options: ['Same', 'same', 'Other'] }), /options must all be different/],
    ['two options only', withItem(0, { options: ['One', 'Two'] }), /3 or 4 options/],
    ['a differing answer with no resolution', withItem(0, { answer: 1 }), /resolution must be "reread"/],
    ['an owner who is not the artifact owner', storyInput({ owner: 'someone else' }), /not the owner of work\/PEB-42\/story\.md/],
    ['a secret-shaped answer', withItem(2, { answer: `see ${fakeToken}` }), /GitHub token/],
    ['an answer that is not a number', withItem(0, { answer: 'B' }), /answer must be 0/],
    ['a target that does not exist', storyInput({ target: 'work/PEB-42/nope.md' }), /does not exist/],
  ];
  for (const [what, input, re] of faults) {
    const r = recordNote(ws, input);
    assert.ok(r.problems.length, `${what}: should be refused`);
    assert.match(r.problems.join('\n'), re, what);
  }
  assert.deepEqual(noteFiles(ws), [], 'nothing was written');
  const cli = OWN(ws, ['record', '--from', fromFile(ws, faults[0][1])]);
  assert.equal(cli.status, 1);
  assert.match(cli.stderr, /Nothing was written/);
  assert.deepEqual(noteFiles(ws), []);
});

test('the outcome is derived from the answer: a claimed match is never recorded unless the answer is the supported option', () => {
  const ws = copyDemoWithClone();
  const claimed = withItem(0, { answer: 1, resolution: 'reread', outcome: 'matches' });
  const r = recordNote(ws, claimed);
  assert.deepEqual(r.problems, []);
  let text = readFile(r.abs);
  assert.match(text, /\*\*Answer\.\*\* A\n\*\*Outcome\.\*\* re-read and agreed/);
  assert.doesNotMatch(text.split('## 2.')[0], /Outcome\.\*\* matches/);
  const r2 = recordNote(ws, withItem(0, { answer: 3, resolution: 'disputed', outcome: 'matches' }));
  text = readFile(r2.abs);
  assert.match(text.split('## 2.')[0], /Outcome\.\*\* disputed/);
  const r3 = recordNote(ws, withItem(0, { answer: 0, outcome: 'matches' }));
  assert.match(readFile(r3.abs).split('## 2.')[0], /Answer\.\*\* Not sure\n\*\*Outcome\.\*\* not sure/);
  const r4 = recordNote(ws, withItem(2, { answer: '' }));
  assert.match(readFile(r4.abs), /Answer\.\*\* Not sure\n\*\*Outcome\.\*\* not sure\n\*\*The artifact says\*\* \(work\/PEB-42\/story\.md L\d+\): "A text due/);
  const parsed = parseNote(readFile(r4.abs));
  assert.deepEqual(parsed.problems, []);
  assert.equal(parsed.items.length, 3);
});

test('target validation: crafted targets are refused and nothing is created outside ownership/', () => {
  const ws = copyDemoWithClone();
  const before = fs.readdirSync(path.dirname(ws));
  for (const bad of ['work/../../x.md', 'work/PEB-42/../../x.md', 'source:../x', 'source:UPPER', 'pr:x#abc', 'pr:pebble-api#abc', 'pr:pebble-api#0', 'pr:pebble-api#1;ls', 'change:pebble-api@../x', 'change:pebble-api@-x', 'nope:docs/a.md', 'pebble-api:../x.md', 'pebble-api:/etc/passwd.md', 'pebble-api:ownership/x.md', 'pebble-api:docs/a.txt']) {
    assert.throws(() => parseTarget(ws, bad, undefined, { cwd: ws }), (e) => e.name === 'OwnError', bad);
    const r = recordNote(ws, storyInput({ target: bad }));
    assert.ok(r.problems.length, bad);
  }
  assert.deepEqual(fs.readdirSync(path.dirname(ws)), before);
  assert.deepEqual(noteFiles(ws), []);
  assert.ok(!fs.existsSync(path.join(path.dirname(ws), 'x.md')));
});

// --- signing --------------------------------------------------------------------------------------------

test('sign refuses without a terminal and leaves the note unchanged; an agent cannot write a signature', () => {
  const ws = copyDemoWithClone();
  const r = recordNote(ws, storyInput());
  const before = readFile(r.abs);
  const s = OWN(ws, ['sign', STORY]);
  assert.notEqual(s.status, 0);
  assert.match(s.stderr, /interactive terminal/);
  assert.equal(readFile(r.abs), before);
  assert.doesNotMatch(readFile(r.abs), /signed:/);
});

test('signNote signs the text; editing the note afterwards makes the signature invalid; re-recording drops it', () => {
  const ws = copyDemoWithClone();
  const r = recordNote(ws, storyInput());
  const st = signNote(ws, r.abs, 'priya');
  assert.equal(st.signed, 'current');
  assert.match(readFile(r.abs), /^signed:\n  signed_by: priya\n/m);
  assert.equal(SYNC(ws).status, 0);
  assert.match(readFile(path.join(ws, STORY)), /Ownership note: \*\*answered by priya on \d{4}-\d{2}-\d{2}\*\* \(0 not sure\)\./);
  let l = LINT(ws);
  assert.ok(!codesOf(l).some((c) => c.startsWith('ownership-')), l.stdout);
  // an edit after signing
  edit(ws, 'ownership/work/PEB-42/story.md', 'The queue that holds the text overnight.', 'Nothing, it cannot fail.');
  l = LINT(ws);
  assert.equal(l.status, 1);
  assert.ok(codesOf(l).includes('ownership-signature-invalid'), l.stdout);
  // re-recording replaces the note and drops the signature
  recordNote(ws, storyInput());
  assert.doesNotMatch(readFile(r.abs), /signed:/);
  assert.equal(SYNC(ws).status, 0);
  l = LINT(ws);
  assert.ok(codesOf(l).includes('ownership-unsigned') && !codesOf(l).includes('ownership-signature-invalid'), l.stdout);
  // a hand-written signature with a made-up hash is refused as invalid
  const forged = readFile(r.abs).replace('\n---\n', `\nsigned:\n  signed_by: priya\n  date: 2026-11-15\n  content_hash: ${'0'.repeat(64)}\n---\n`);
  fs.writeFileSync(r.abs, forged);
  assert.equal(noteState(ws, r.abs).signed, 'invalid');
  assert.ok(codesOf(LINT(ws)).includes('ownership-signature-invalid'));
});

test('signNote refuses an outdated note and a path outside ownership/', () => {
  const ws = copyDemoWithClone();
  const r = recordNote(ws, storyInput());
  edit(ws, STORY, Q1, 'Order status changes are logged later; the text is held.');
  assert.throws(() => signNote(ws, r.abs, 'priya'), /outdated/);
  assert.throws(() => signNote(ws, STORY, 'priya'), /not under ownership/);
});

// --- freshness ------------------------------------------------------------------------------------------

test('a note is outdated only when a quoted line disappears, not on an edit elsewhere', () => {
  const ws = copyDemoWithClone();
  const r = recordNote(ws, storyInput());
  signNote(ws, r.abs, 'priya');
  edit(ws, STORY, '- The rule applies to the text for an order that is ready. [^3]', '- The rule applies to the text for an order that is ready, nothing else. [^3]');
  assert.equal(SYNC(ws).status, 0);
  let l = LINT(ws);
  assert.ok(!codesOf(l).includes('ownership-outdated'), l.stdout);
  assert.equal(noteState(ws, r.abs).fresh, 'current');
  edit(ws, STORY, Q1, 'Order status changes are logged later; the text is held.');
  assert.equal(SYNC(ws).status, 0);
  l = LINT(ws);
  assert.ok(codesOf(l).includes('ownership-index-stale'), 'the index shows the state, so it is regenerated like a banner: ' + l.stdout);
  assert.equal(OWN(ws, ['index']).status, 0);
  l = LINT(ws);
  assert.ok(codesOf(l).includes('ownership-outdated'), l.stdout);
  assert.match(l.stdout, /ownership\/work\/PEB-42\/story\.md:1 warning \[ownership-outdated\]/, 'outdated is a warning, never a block');
  assert.doesNotMatch(l.stdout, /error \[ownership-/);
  assert.deepEqual(noteState(ws, r.abs).staleItems, [1]);
  assert.match(readFile(path.join(ws, STORY)), /Ownership note from \d{4}-\d{2}-\d{2}, \*\*but lines it quotes have changed\.\*\*/);
});

test('lint reports a note whose target has gone, and a note that is not a valid note', () => {
  const ws = copyDemoWithClone();
  const r = recordNote(ws, storyInput());
  fs.rmSync(path.join(ws, 'work/PEB-42/story.md'));
  assert.ok(codesOf(LINT(ws)).includes('ownership-target-missing'));
  const ws2 = copyDemoWithClone();
  recordNote(ws2, storyInput());
  write(path.join(ws2, 'ownership', 'junk.md'), '---\ntitle: x\n---\n\nnot a note\n');
  const l = LINT(ws2);
  assert.ok(codesOf(l).includes('ownership-schema'), l.stdout);
  assert.equal(r.problems.length, 0);
});

// --- expectation, banner, index -------------------------------------------------------------------------

test('an approved high-tier artifact with no note warns; mode off silences it; warnings never fail lint', () => {
  const ws = copyDemoWithClone();
  const DN = 'work/PEB-42/design-note.md';
  assert.doesNotMatch(readFile(path.join(ws, DN)), /Ownership note/);
  assert.equal(SYNC(ws).status, 0);
  assert.doesNotMatch(readFile(path.join(ws, DN)), /Ownership note/, 'no note and not expected leaves the banner alone');
  assert.equal(script(ws, 'sync-status.mjs', ['--check']).status, 0);
  edit(ws, DN, 'kind: design-note\n', 'kind: design-note\ntier: high\n');
  assert.ok(!codesOf(LINT(ws)).includes('ownership-expected'), 'not expected until the owner has approved it');
  recordApproval(ws, DN, 'priya');
  let l = LINT(ws);
  assert.ok(codesOf(l).includes('ownership-expected'), l.stdout);
  assert.match(readFile(path.join(ws, DN)), /Ownership note: \*\*not done\.\*\*/);
  assert.equal(l.status, 0, l.stdout);
  assert.equal(LINT(ws, ['--strict']).status, 1, 'only --strict turns a warning into a failure');
  assert.deepEqual(ownershipPolicy(loadConfig(ws)), { mode: 'suggest', questions: 3, expect_tiers: ['high'] });
  fs.appendFileSync(path.join(ws, 'aik.config.yaml'), '\nownership:\n  mode: off\n');
  assert.equal(SYNC(ws).status, 0);
  l = LINT(ws);
  assert.ok(!codesOf(l).includes('ownership-expected'), l.stdout);
  assert.doesNotMatch(readFile(path.join(ws, DN)), /Ownership note/);
});

test('mode expect asks for a note on every approved person-owned artifact, never on a generated one', () => {
  const ws = copyDemoWithClone();
  fs.appendFileSync(path.join(ws, 'aik.config.yaml'), '\nownership:\n  mode: expect\n');
  recordApproval(ws, STORY, 'priya');
  recordApproval(ws, 'work/PEB-42/check.md', 'priya');
  const l = LINT(ws);
  const expected = l.stdout.split('\n').filter((x) => x.includes('[ownership-expected]'));
  assert.equal(expected.length, 1, l.stdout);
  assert.match(expected[0], /story\.md/);
  const config = loadConfig(ws);
  const policy = ownershipPolicy(config);
  assert.equal(isExpected(policy, { data: { tier: 'small' } }, { generated: false }), true);
  assert.equal(isExpected(policy, { data: { tier: 'high' } }, { generated: true }), false);
  assert.equal(isExpected({ ...policy, mode: 'off' }, { data: { tier: 'high' } }, { generated: false }), false);
});

test('the index is generated: a hand edit is caught, it names topics people were unsure of, and it keeps no scores or per-person totals', () => {
  const ws = copyDemoWithClone();
  recordNote(ws, withItem(0, { answer: 0 }));
  assert.equal(SYNC(ws).status, 0);
  const index = readFile(path.join(ws, 'ownership', 'index.md'));
  assert.match(index, /Topics answered "not sure" or disputed \(1\)/);
  assert.match(index, /boundary: "Which of these is out of scope for this story\?" - not sure/);
  assert.doesNotMatch(index, /score|total|percent|%/i);
  assert.equal(OWN(ws, ['index', '--check']).status, 0);
  edit(ws, 'ownership/index.md', '# Ownership notes\n', '# Ownership notes (edited by hand)\n');
  const l = LINT(ws);
  assert.ok(codesOf(l).includes('ownership-index-stale'), l.stdout);
  assert.equal(OWN(ws, ['index', '--check']).status, 1);
  assert.equal(OWN(ws, ['index']).status, 0);
  assert.ok(!codesOf(LINT(ws)).includes('ownership-index-stale'));
});

test('due lists only the artifacts of the named owner whose note is missing, unsigned or outdated, expected ones first', () => {
  const ws = copyDemoWithClone();
  const mine = JSON.parse(OWN(ws, ['due', '--by', 'priya', '--json']).stdout);
  assert.ok(mine.length > 0);
  for (const row of mine) assert.match(readFile(path.join(ws, row.target)), /^owner: priya$/m, row.target);
  assert.ok(mine.some((r) => r.target === STORY));
  assert.ok(mine.every((r) => !['brief', 'check', 'release-note'].includes(r.kind)), 'generated kinds are not asked for');
  assert.deepEqual(JSON.parse(OWN(ws, ['due', '--by', 'nobody-here', '--json']).stdout), []);
  // a signed note takes the artifact off the list; a high-tier approved one with no note comes first
  signNote(ws, recordNote(ws, storyInput()).abs, 'priya');
  const after = JSON.parse(OWN(ws, ['due', '--by', 'priya', '--json']).stdout);
  assert.ok(!after.some((r) => r.target === STORY));
  edit(ws, 'work/PEB-42/design-note.md', 'kind: design-note\n', 'kind: design-note\ntier: high\n');
  recordApproval(ws, 'work/PEB-42/design-note.md', 'priya');
  const owner = readFile(path.join(ws, 'work/PEB-42/design-note.md')).match(/^owner: (.+)$/m)[1];
  const list = JSON.parse(OWN(ws, ['due', '--by', owner, '--json']).stdout);
  const first = list[0];
  assert.equal(first.expected, true, JSON.stringify(list));
  assert.equal(first.target, 'work/PEB-42/design-note.md');
});

// --- placement (a document in another registered repo) --------------------------------------------------

test('a document in another repo: nothing is written until the person has chosen where notes go, and the choice is remembered', () => {
  const { ws, clone } = wsWithDocClone('adapters:\n  repo: manual\n');
  const input = fromFile(ws, prpInput({ target: path.join(clone, PRP_REL) }));
  const refused = OWN(ws, ['record', '--from', input]);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /place pebble-api --to repo\|workspace/);
  assert.deepEqual(noteFiles(ws), []);
  assert.deepEqual(noteFiles(clone), []);
  assert.equal(OWN(ws, ['place', 'pebble-api', '--to', 'repo']).status, 0);
  assert.match(localYaml(ws), /repo_paths:/);
  assert.match(localYaml(ws), /adapters:/, 'the other keys of local.yaml are untouched');
  assert.match(localYaml(ws), /ownership:\n  place:\n    pebble-api: repo/);
  const ok = OWN(ws, ['record', '--from', input]);
  assert.equal(ok.status, 0, ok.stderr);
  const inRepo = path.join(clone, 'ownership', ...PRP_REL.split('/'));
  assert.ok(fs.existsSync(inRepo), 'the note is in the repo, beside the document');
  assert.ok(ok.stdout.includes(inRepo));
  assert.match(readFile(inRepo), /^target: "pebble-api:sdlc\/epics\/E-12\/features\/F-3\/prp\.md"$/m);
  assert.match(readFile(inRepo), /^commit: "?[0-9a-f]{40}"?$/m);
  assert.deepEqual(noteFiles(ws).filter((f) => f !== 'index.md'), []);
  assert.equal(git(clone, 'log', '--oneline', '-1').includes('add docs'), true, 'nothing was committed in the repo');
  // a second record needs no new choice
  assert.equal(OWN(ws, ['record', '--from', input]).status, 0);
  // changing the choice sends the next note to the workspace
  assert.equal(OWN(ws, ['place', 'pebble-api', '--to', 'workspace']).status, 0);
  assert.equal(OWN(ws, ['record', '--from', input]).status, 0);
  assert.ok(fs.existsSync(path.join(ws, 'ownership', 'pebble-api', ...PRP_REL.split('/'))));
  const shown = OWN(ws, ['place']);
  assert.match(shown.stdout, /pebble-api: workspace \(your choice\)/);
});

test('placement: a team default works with nothing remembered, a personal choice overrides it, bad ids and values are refused', () => {
  const { ws, clone } = wsWithDocClone();
  fs.appendFileSync(path.join(ws, 'aik.config.yaml'), '\nownership:\n  place_default: repo\n');
  const config = loadConfig(ws);
  assert.equal(placement(config, { ownership: {} }, 'pebble-api'), 'repo');
  const r = recordNote(ws, prpInput());
  assert.deepEqual(r.problems, []);
  assert.equal(r.abs, path.join(clone, 'ownership', ...PRP_REL.split('/')));
  setPlacement(ws, 'pebble-api', 'workspace');
  assert.equal(recordNote(ws, prpInput()).abs, path.join(ws, 'ownership', 'pebble-api', ...PRP_REL.split('/')));
  assert.equal(OWN(ws, ['place', 'not-registered', '--to', 'repo']).status, 1);
  assert.equal(OWN(ws, ['place', 'pebble-api', '--to', 'elsewhere']).status, 1);
  assert.equal(OWN(ws, ['place', 'pebble-api']).status, 1);
  assert.equal(OWN(ws, ['place', '--to', 'repo']).status, 1);
  // a document of an unregistered repo is refused with the way to register it
  const stray = path.join(tmp(), 'stray'); fs.mkdirSync(stray); git(stray, 'init', '-q'); write(path.join(stray, 'a.md'), '# A\n');
  const res = resolveInput(ws, path.join(stray, 'a.md'));
  assert.match(res.problem, /not a registered repo/);
  assert.match(res.hint, /ingest\.mjs repo .* --id <id>/);
  assert.equal(OWN(ws, ['place', 'pebble-api', '--to', 'repo']).status, 0);
});

test('paths: a deep file resolves to <source-id>:<rel>; a symlink or .. leaving the clone, and a note itself, are refused', () => {
  const { ws, clone } = wsWithDocClone();
  const t = parseTarget(ws, path.join(clone, PRP_REL), undefined, { cwd: ws });
  assert.equal(t.id, `pebble-api:${PRP_REL}`);
  assert.equal(PRP_REL.split('/').length, 6);
  const outside = path.join(tmp(), 'secret.md'); write(outside, '# Secret\n');
  fs.symlinkSync(outside, path.join(clone, 'docs', 'link.md'));
  assert.throws(() => parseTarget(ws, path.join(clone, 'docs', 'link.md'), undefined, { cwd: ws }), /symlink/);
  assert.throws(() => parseTarget(ws, path.join(clone, 'docs', '..', '..', 'secret.md'), undefined, { cwd: ws }), /./);
  write(path.join(clone, 'ownership', 'x.md'), '# x\n');
  assert.throws(() => parseTarget(ws, path.join(clone, 'ownership', 'x.md'), undefined, { cwd: ws }), /note has no note|itself an ownership note/);
  assert.throws(() => parseTarget(ws, path.join(clone, 'src', 'server.ts'), undefined, { cwd: ws }), /only Markdown/);
  assert.throws(() => parseTarget(ws, path.join(ws, 'kb', 'index.md'), undefined, { cwd: ws }), /outside work/);
  assert.equal(parseTarget(ws, path.join(ws, STORY), undefined, { cwd: '/' }).id, STORY);
});

// --- resolve --------------------------------------------------------------------------------------------

test('resolve: an absolute path, a relative path and a ~ path all give the same single target', () => {
  const { ws, clone } = wsWithDocClone();
  const abs = JSON.parse(OWN(ws, ['resolve', path.join(clone, PRP_REL)]).stdout);
  const rel = JSON.parse(OWN(ws, ['resolve', PRP_REL], { cwd: clone }).stdout);
  const home = JSON.parse(OWN(ws, ['resolve', `~/${path.basename(clone)}/${PRP_REL}`], { env: { HOME: path.dirname(clone) } }).stdout);
  for (const r of [abs, rel, home]) {
    assert.equal(r.problem, null);
    assert.deepEqual(r.targets.map((x) => [x.id, x.type]), [[`pebble-api:${PRP_REL}`, 'repo']]);
  }
  assert.equal(abs.targets[0].title, 'Quiet hours PRP');
  assert.equal(abs.targets[0].state, 'none');
  const workFile = JSON.parse(OWN(ws, ['resolve', STORY]).stdout);
  assert.equal(workFile.targets[0].id, STORY);
});

test('resolve: a folder gives one target per document, skips ownership/ and generated files, and caps at 20', () => {
  const { ws, clone } = wsWithDocClone();
  write(path.join(clone, 'docs', 'ownership', 'skipped.md'), '# no\n');
  write(path.join(clone, 'docs', 'index.md'), '# index\n');
  write(path.join(clone, 'docs', '.hidden', 'h.md'), '# hidden\n');
  write(path.join(clone, 'docs', 'node_modules', 'n.md'), '# nm\n');
  write(path.join(clone, 'docs', 'left-out-story.md'), '# generated\n');
  write(path.join(clone, 'docs', 'a', 'b', 'c', 'd', 'too-deep.md'), '# deep\n');
  let r = JSON.parse(OWN(ws, ['resolve', path.join(clone, 'docs')]).stdout);
  assert.deepEqual(r.targets.map((x) => x.id), ['pebble-api:docs/design.md']);
  const one = r;
  assert.equal(one.problem, null);
  write(path.join(clone, 'docs', 'a', 'b', 'c', 'ok.md'), '# three levels below\n');
  r = JSON.parse(OWN(ws, ['resolve', path.join(clone, 'docs')]).stdout);
  assert.deepEqual(r.targets.map((x) => x.id), ['pebble-api:docs/a/b/c/ok.md', 'pebble-api:docs/design.md']);
  for (let i = 0; i < 25; i++) write(path.join(clone, 'many', `d${String(i).padStart(2, '0')}.md`), `# Doc ${i}\n`);
  r = JSON.parse(OWN(ws, ['resolve', path.join(clone, 'many')]).stdout);
  assert.equal(r.targets.length, 20);
  assert.equal(r.more, 5);
  assert.match(r.hint, /5 more not listed/);
  // work/PEB-42/ lists that item's artifacts and not the generated left-out lists
  r = JSON.parse(OWN(ws, ['resolve', 'work/PEB-42/']).stdout);
  const ids = r.targets.map((x) => x.id);
  assert.ok(ids.includes(STORY) && ids.includes('work/PEB-42/design-note.md'));
  assert.ok(!ids.some((i) => i.includes('left-out')));
  assert.equal(ids.length, 9);
  const empty = path.join(clone, 'empty'); fs.mkdirSync(empty);
  const none = OWN(ws, ['resolve', empty]);
  assert.equal(none.status, 1);
  assert.match(JSON.parse(none.stdout).problem, /no documents found/);
  const missing = OWN(ws, ['resolve', path.join(clone, 'nope')]);
  assert.equal(missing.status, 1);
  assert.match(JSON.parse(missing.stdout).problem, /path does not exist/);
});

test('resolve: a repo root on a feature branch is the change on that branch; on the default branch it says there is none', () => {
  const { ws, clone } = wsWithDocClone();
  const onMain = OWN(ws, ['resolve', clone]);
  assert.equal(onMain.status, 1);
  assert.match(JSON.parse(onMain.stdout).problem, /default branch \(main\)/);
  git(clone, 'checkout', '-q', 'feature/quiet-hours');
  const r = JSON.parse(OWN(ws, ['resolve', clone]).stdout);
  assert.equal(r.problem, null);
  assert.equal(r.targets[0].id, 'change:pebble-api@feature/quiet-hours');
  assert.equal(r.targets[0].type, 'change');
  assert.equal(r.targets[0].head, git(clone, 'rev-parse', 'HEAD'));
  assert.equal(r.targets[0].base, git(clone, 'merge-base', 'HEAD', 'main'));
  assert.equal(r.targets[0].files, 4);
  // a branch with no commits of its own
  git(clone, 'checkout', '-q', '-b', 'empty-branch', 'main');
  assert.match(JSON.parse(OWN(ws, ['resolve', clone]).stdout).problem, /no commits that main lacks/);
});

test('resolve: GitHub pull request and file URLs map to the registered repo however its remote is written; unknown ones are refused', () => {
  const { ws, clone } = wsWithDocClone();
  // the clone has no origin yet: each remote below is added, tried and removed
  for (const remote of ['https://github.com/pebble/pebble-api.git', 'https://github.com/pebble/pebble-api', 'git@github.com:pebble/pebble-api.git', 'https://ci-user:placeholder@github.com/Pebble/Pebble-API.git', 'ssh://git@github.com/PEBBLE/pebble-api.git']) {
    git(clone, 'remote', 'add', 'origin', remote);
    const pr = resolveInput(ws, 'https://github.com/Pebble/pebble-api/pull/17');
    assert.equal(pr.problem, null, remote);
    assert.deepEqual(pr.targets.map((t) => t.id), ['pr:pebble-api#17'], remote);
    const file = resolveInput(ws, `https://github.com/pebble/pebble-api/blob/main/${PRP_REL}`);
    assert.deepEqual(file.targets.map((t) => t.id), [`pebble-api:${PRP_REL}`], remote);
    git(clone, 'remote', 'remove', 'origin');
  }
  git(clone, 'remote', 'add', 'origin', 'https://github.com/pebble/pebble-api.git');
  // a branch name with a slash: every split of <ref>/<path> is tried against the clone, and the ref is never fetched
  assert.deepEqual(resolveInput(ws, `https://github.com/pebble/pebble-api/blob/feature/quiet-hours/${PRP_REL}`).targets.map((t) => t.id), [`pebble-api:${PRP_REL}`]);
  const other = resolveInput(ws, 'https://github.com/elsewhere/other/pull/3');
  assert.match(other.problem, /not a registered repo/);
  assert.match(other.hint, /ingest\.mjs repo/);
  const gone = resolveInput(ws, 'https://github.com/pebble/pebble-api/blob/main/docs/missing.md');
  assert.match(gone.problem, /not in the clone/);
  assert.match(gone.hint, /Pull or check out the branch/);
  for (const bad of ['https://github.com/pebble/pebble-api/issues/4', 'https://github.com/pebble', 'https://github.com/pebble/pebble-api/pull/x']) {
    const r = resolveInput(ws, bad);
    assert.ok(r.problem && r.targets.length === 0, bad);
    assert.match(r.hint, /GitHub pull request URL/);
  }
});

test('resolve: a document URL matches an ingested source by location (or a URL in its note); anything else gets a hint or is refused', () => {
  const ws = copyDemoWithClone();
  edit(ws, 'sources/manifest.yaml', 'location: notify-prd.md', 'location: "https://acme.atlassian.net/wiki/spaces/PAY/pages/123/Quiet+hours"');
  const hit = resolveInput(ws, 'https://acme.atlassian.net/wiki/spaces/PAY/pages/123/Quiet+hours?src=share#heading');
  assert.equal(hit.problem, null);
  assert.deepEqual(hit.targets.map((t) => [t.id, t.type]), [['source:notify-prd-original', 'source']]);
  assert.equal(hit.targets[0].state, 'none');
  edit(ws, 'sources/manifest.yaml', 'location: notify-story.md', 'location: notify-story.md\n    note: "Exported from https://acme.atlassian.net/wiki/spaces/PAY/pages/456/Story on 2026-11-10"');
  assert.deepEqual(resolveInput(ws, 'https://acme.atlassian.net/wiki/spaces/PAY/pages/456/Story/').targets.map((t) => t.id), ['source:notify-story-original']);
  const missing = resolveInput(ws, 'https://acme.atlassian.net/wiki/spaces/PAY/pages/999/Other');
  assert.match(missing.problem, /not ingested/);
  assert.match(missing.hint, /\/aik-ingest/);
  for (const bad of ['http://acme.atlassian.net/wiki/spaces/PAY/pages/123/Quiet+hours', 'https://acme.atlassian.net/wiki/../etc/passwd', 'https://acme.atlassian.net/wiki/%2e%2e/x', 'https://acme.atlassian.net/wiki/a%2Fb', 'ftp://x/y', 'https://']) {
    const r = resolveInput(ws, bad);
    assert.ok(r.problem && !r.targets.length, bad);
  }
  // an ingested document gets its note in the workspace, with no placement question
  const rec = recordNote(ws, {
    target: 'source:notify-prd-original', owner: 'Ada Example',
    items: [
      { type: 'choice', focus: 'background', question: 'What does the PRD say about notifications today?', options: ['Customers get no automated notification after payment', 'Customers get an email at every step', 'Customers get a text when the order is ready'], expected: 1, answer: 1, quote: 'Pebble Pizza customers receive no automated notification at any point after payment.' },
      { type: 'words', focus: 'explain', question: 'What would you check first if this turned out wrong after handover?', answer: 'Whether a text is already sent today.', quote: 'Reduce uncertainty for customers after they have paid.' },
    ],
  });
  assert.deepEqual(rec.problems, []);
  assert.equal(rec.abs, path.join(ws, 'ownership', 'source', 'notify-prd-original.md'));
  assert.match(readFile(rec.abs), /^target_type: source$/m);
  assert.match(readFile(rec.abs), /\(source:notify-prd-original L\d+\)/);
});

// --- the three target kinds that need a clone -----------------------------------------------------------

test('a change target: the note for a local branch is recorded, a quote absent at head is refused, and head and path never reach a shell', () => {
  const { ws, clone } = wsWithDocClone();
  git(clone, 'checkout', '-q', 'feature/quiet-hours');
  const head = git(clone, 'rev-parse', 'HEAD');
  const base = git(clone, 'merge-base', 'HEAD', 'main');
  const target = 'change:pebble-api@feature/quiet-hours';
  const item = (patch = {}) => ({ type: 'choice', focus: 'why the change', question: 'What does the new code hold back?', options: ['Customer texts between 22:00 and 07:00', 'Refund requests', 'Order status updates'], expected: 1, answer: 1, path: 'src/notifications/quiet-hours.ts', quote: "No customer text between 22:00 and 07:00 in the customer's local time", ...patch });
  const words = { type: 'words', focus: 'proof', question: 'What would you check first if this turned out wrong after handover?', answer: 'The 07:00 boundary.', path: 'tests/quiet-hours.test.ts', quote: 'a text due at 23:15 local is held until 07:00' };
  const input = (over = {}) => ({ target, owner: 'Ada Example', head, items: [item(), words], ...over });
  // nothing remembered about placement yet: refused, nothing written
  assert.throws(() => recordNote(ws, input()), /nothing is remembered/);
  setPlacement(ws, 'pebble-api', 'workspace');
  const ok = recordNote(ws, input());
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.abs, path.join(ws, 'ownership', 'pebble-api', 'change', 'feature-quiet-hours.md'));
  const text = readFile(ok.abs);
  assert.match(text, new RegExp(`^head: "?${head}"?$`, 'm'));
  assert.match(text, new RegExp(`^base: "?${base}"?$`, 'm'));
  assert.match(text, /\(src\/notifications\/quiet-hours\.ts L1\): "No customer text/);
  assert.equal(noteState(ws, ok.abs).fresh, 'current', 'a change note is a snapshot at head');
  // refused: a quote that is not in the file at head, a path that does not exist at head, a head that is not a commit
  const bad = [
    [input({ items: [item({ quote: 'No customer text between 22:00 and 07:00 on Sundays only please' }), words] }), /does not appear word for word/],
    [input({ items: [item({ path: 'src/notifications/missing.ts' }), words] }), /does not exist in "pebble-api"/],
    [input({ head: '$(touch pwned)' }), /head must be a commit hash/],
    [input({ head: 'a'.repeat(40) }), /not in the clone/],
    [input({ items: [item({ path: '--output=pwned' }), words] }), /must be a relative file path/],
    [input({ items: [item({ path: '../outside.ts' }), words] }), /must be a relative file path/],
    [input({ items: [item({ path: undefined }), words] }), /must be a relative file path/],
  ];
  for (const [inp, re] of bad) assert.match(recordNote(ws, inp).problems.join('\n'), re);
  assert.ok(!fs.existsSync(path.join(ws, 'pwned')) && !fs.existsSync(path.join(clone, 'pwned')) && !fs.existsSync(path.join(process.cwd(), 'pwned')));
  // two different targets cannot share one note file
  git(clone, 'checkout', '-q', '-b', 'feature-quiet-hours', 'feature/quiet-hours');
  assert.throws(() => recordNote(ws, input({ target: 'change:pebble-api@feature-quiet-hours' })), /already holds the note for change:pebble-api@feature\/quiet-hours/);
});

test('a pull request target: stored in the workspace with no placement question; quotes are read at head with git show', () => {
  const { ws, clone } = wsWithDocClone();
  const head = git(clone, 'rev-parse', 'feature/quiet-hours');
  const input = (patch = {}) => ({
    target: 'pr:pebble-api#12', owner: 'Ada Example', head,
    items: [
      { type: 'choice', focus: 'failure path', question: 'What does the changed code do when the job restarts?', options: ['Sends the held text once', 'Drops the text', 'Sends it twice'], expected: 1, answer: 1, path: 'src/notifications/quiet-hours.ts', quote: 'a held text goes out at 07:00', ...patch },
      { type: 'words', focus: 'proof', question: 'What would you check first if this turned out wrong after handover?', answer: '', path: 'tests/quiet-hours.test.ts', quote: 'a text due at 12:00 local is sent immediately' },
    ],
  });
  const ok = recordNote(ws, input());
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.abs, path.join(ws, 'ownership', 'pr', 'pebble-api', '12.md'));
  assert.match(readFile(ok.abs), /^head: /m);
  assert.match(recordNote(ws, input({ quote: 'a held text goes out on Tuesdays only' })).problems.join(), /does not appear word for word/);
  assert.match(recordNote(ws, input({ path: 'src/../../etc/passwd' })).problems.join(), /must be a relative file path/);
  const show = OWN(ws, ['show', 'pr:pebble-api#12', '--paste']);
  assert.equal(show.status, 0, show.stderr);
  assert.match(show.stdout, /^\*\*Ownership note\*\* \(aik\): pr:pebble-api#12$/m);
  assert.match(show.stdout, /Owner: Ada Example, \d{4}-\d{2}-\d{2}, not signed yet\./);
  assert.match(show.stdout, /- failure path: matches/);
  assert.match(show.stdout, /- proof: not sure/);
  assert.match(show.stdout, /Full note: ownership\/pr\/pebble-api\/12\.md in the aik workspace/);
  assert.equal(OWN(ws, ['show', 'pr:pebble-api#99']).status, 1);
});

// --- the index across repos -----------------------------------------------------------------------------

test('a note kept in a clone appears in the workspace index under its repo; with the clone gone the index says it was not scanned', () => {
  const { ws, clone } = wsWithDocClone();
  setPlacement(ws, 'pebble-api', 'repo');
  const r = recordNote(ws, prpInput());
  assert.deepEqual(r.problems, []);
  signNote(ws, r.abs, 'Ada Example');
  let index = readFile(path.join(ws, 'ownership', 'index.md'));
  const tail = index.split('## Notes stored in other repositories')[1];
  assert.match(tail, /### pebble-api\n\n#### pebble-api\n\n##### sdlc\/epics/);
  assert.match(tail, /\| \[sdlc\/epics\/E-12\/features\/F-3\/prp\.md\]\(sdlc\/epics\/E-12\/features\/F-3\/prp\.md\) \| pebble-api:sdlc\/epics\/E-12\/features\/F-3\/prp\.md \| Ada Example \| \d{4}-\d{2}-\d{2} \| signed \| 0 \|/);
  assert.match(index.split('## Notes stored in other repositories')[0], /Notes in this workspace \(0\)/);
  const l = LINT(ws);
  assert.ok(!codesOf(l).includes('ownership-index-stale'), l.stdout);
  // a problem in a repo that does not run aik lint shows in the State column
  edit(clone, `ownership/${PRP_REL}`, 'The job restart path.', 'Nothing.');
  assert.equal(OWN(ws, ['index']).status, 0);
  assert.match(readFile(path.join(ws, 'ownership', 'index.md')), /signature invalid/);
  // with the clone gone, the part of the index every machine agrees on is unchanged, so lint is not flaky between machines
  const before = readFile(path.join(ws, 'ownership', 'index.md')).split('## Notes stored in other repositories')[0];
  fs.rmSync(clone, { recursive: true, force: true });
  assert.equal(OWN(ws, ['index']).status, 0);
  index = readFile(path.join(ws, 'ownership', 'index.md'));
  assert.match(index, /Not scanned on this machine/);
  assert.equal(index.split('## Notes stored in other repositories')[0], before);
  assert.equal(OWN(ws, ['index', '--check']).status, 0);
  assert.ok(!codesOf(LINT(ws)).includes('ownership-index-stale'));
  assert.deepEqual(listNotes(ws).notScanned, ['pebble-api']);
});

test('list reports each note and its state as JSON', () => {
  const ws = copyDemoWithClone();
  const r = recordNote(ws, storyInput());
  signNote(ws, r.abs, 'priya');
  const j = JSON.parse(OWN(ws, ['list', '--json']).stdout);
  assert.equal(j.notes.length, 1);
  assert.equal(j.notes[0].target, STORY);
  assert.equal(j.notes[0].state, 'signed');
  assert.equal(j.notes[0].owner, 'priya');
  assert.equal(OWN(ws, ['list']).stdout.includes('ownership/work/PEB-42/story.md'), true);
});

// --- configuration, the engine's own files, security ----------------------------------------------------

test('config: an ownership block validates and an unknown or out-of-range value is reported', () => {
  const ws = copyDemoWithClone();
  fs.appendFileSync(path.join(ws, 'aik.config.yaml'), '\nownership:\n  mode: expect\n  questions: 4\n  expect_tiers: [high, medium]\n  place_default: workspace\n');
  assert.doesNotThrow(() => loadConfig(ws));
  assert.deepEqual(ownershipPolicy(loadConfig(ws)), { mode: 'expect', questions: 4, expect_tiers: ['high', 'medium'] });
  for (const [from, to, re] of [
    ['mode: expect', 'mode: loud', /ownership\.mode/],
    ['questions: 4', 'questions: 9', /ownership\.questions/],
    ['place_default: workspace', 'place_default: nowhere', /ownership\.place_default/],
    ['place_default: workspace', 'place_default: workspace\n  frobnicate: 1', /frobnicate/],
  ]) {
    const w = copyDemoWithClone();
    fs.appendFileSync(path.join(w, 'aik.config.yaml'), '\nownership:\n  mode: expect\n  questions: 4\n  expect_tiers: [high, medium]\n  place_default: workspace\n');
    edit(w, 'aik.config.yaml', from, to);
    assert.throws(() => loadConfig(w), re, to);
    assert.notEqual(LINT(w).status, 0);
  }
});

test('the note format round-trips, and the hash covers every answer', () => {
  const ws = copyDemoWithClone();
  const { note, problems } = validateInput(ws, storyInput({ findings: ['F-0001'] }));
  assert.deepEqual(problems, []);
  const text = renderNote(note);
  const parsed = parseNote(text);
  assert.deepEqual(parsed.problems, []);
  assert.deepEqual(parsed.items.map((i) => [i.focus, i.type, i.answer, i.outcome]), [['boundary', 'choice', 2, 'matches'], ['criterion edge', 'choice', 1, 'matches'], ['explain', 'words', 'The queue that holds the text overnight.', 'answered']]);
  assert.deepEqual(parsed.data.findings, ['F-0001']);
  const flipped = parseNote(text.replace('**Answer.** B', '**Answer.** A'));
  assert.notEqual(noteHash(flipped.data, flipped.body), noteHash(parsed.data, parsed.body));
  assert.match(validateInput(ws, storyInput({ findings: ['F-9999'] })).problems.join(), /does not exist in findings/);
  assert.match(validateInput(ws, storyInput({ findings: ['../x'] })).problems.join(), /not an id like F-0001/);
});

test('remotes are compared without credentials or case; hosts other than the one asked for never match', () => {
  assert.deepEqual(parseRemote('https://tok@github.com/Org/Repo.git'), { host: 'github.com', owner: 'org', name: 'repo' });
  assert.deepEqual(parseRemote('git@github.com:Org/Repo'), { host: 'github.com', owner: 'org', name: 'repo' });
  assert.deepEqual(parseRemote('github.com/Org/Repo'), { host: 'github.com', owner: 'org', name: 'repo' });
  assert.equal(parseRemote('(local only) pebble-api'), null);
  assert.equal(parseRemote('https://example.invalid/pebble/pebble-api.git').host, 'example.invalid');
});

test('the engine ships the ownership schema, the skill and the template folder, and the docs only name flags the script has', () => {
  for (const f of ['engine/schema/ownership.schema.json', 'engine/scripts/own.mjs', 'engine/scripts/lib/own.mjs', 'engine/skills/aik-own/SKILL.md', 'engine/skills/aik-own/question-guides.md', 'workspace-template/ownership/.gitkeep']) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), f);
  }
  const help = node([path.join(ROOT, 'engine', 'scripts', 'own.mjs'), '--help']).stdout;
  for (const sub of ['due', 'resolve', 'place', 'record', 'sign', 'show', 'list', 'index']) assert.match(help, new RegExp(`own\\.mjs ${sub}`));
  assert.equal(node([path.join(ROOT, 'engine', 'scripts', 'own.mjs'), '--bogus']).status, 1);
  assert.match(fs.readFileSync(path.join(ROOT, 'workspace-template', 'aik.config.yaml'), 'utf8'), /^# ownership:$/m);
});

test('own.mjs has no way to sign without a person: sign needs a terminal, and no other command writes a signature', () => {
  const src = fs.readFileSync(path.join(ROOT, 'engine', 'scripts', 'own.mjs'), 'utf8');
  assert.equal([...src.matchAll(/signNote\(/g)].length, 1, 'signNote is called from the sign command only');
  assert.match(src, /isTTY/);
  const lib = fs.readFileSync(path.join(ROOT, 'engine', 'scripts', 'lib', 'own.mjs'), 'utf8');
  assert.doesNotMatch(lib, /execSync|spawnSync|shell:\s*true|child_process/, 'git is only run through the argument-array helper');
  assert.doesNotMatch(src + lib, /\bfetch\(|https\.request|http\.request|XMLHttpRequest/, 'no network call');
  assert.doesNotMatch(lib + src, /\+?\d{9,15}/);
});
