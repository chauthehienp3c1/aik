// `work approve`, `own sign` and `adapters set` ask a person to confirm. While the question waits no lock is held, so another writer is not
// blocked by a prompt left open; the workspace write lock is taken after the answer, and what the person was shown is checked again.
// The terminal is replaced by an injected `ask`, as in the other prompt tests; second writers are real processes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { copyDemo, copyDemoWithClone, node, write, readFile, TEST_CURSOR_HOME } from './helpers.mjs';
import { approveWithAnswer } from '../engine/scripts/work.mjs';
import { signWithAnswer } from '../engine/scripts/own.mjs';
import { setAdapter } from '../engine/scripts/adapters.mjs';
import { noteState } from '../engine/scripts/lib/own.mjs';
import { LOCK_FILE } from '../engine/scripts/lib/workspace-lock.mjs';

const ENV = { AIK_CURSOR_HOME: TEST_CURSOR_HOME, PATH: process.env.PATH };
const lockPath = (ws) => path.join(ws, LOCK_FILE);
const STORY = 'work/PEB-42/story.md';
const quiet = (fn) => { const log = console.log; console.log = () => {}; return Promise.resolve().then(fn).finally(() => { console.log = log; }); };

/** Another writer, as a separate process: build-index writes kb/index.md only when it differs, and takes the lock either way. */
// (a process this test starts must not inherit AIK_LOCK_HOLDER, which is how a lock holder's own children are let through)
const otherWriter = (ws) => node([path.join(ws, 'scripts', 'build-index.mjs'), '--workspace', ws], { env: { AIK_LOCK_HOLDER: '' } });
const REFUSED = /another aik command is writing to this workspace/;

/** A second process that holds the write lock (as another agent's ingest would) until it is killed. */
async function holdLock(ws, command = 'ingest folder') {
  const code = `import { lockWorkspace } from ${JSON.stringify(path.resolve('engine/scripts/lib/workspace-lock.mjs'))};lockWorkspace(${JSON.stringify(ws)}, ${JSON.stringify(command)});process.stdout.write('held');setTimeout(()=>{}, 30000);`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve) => child.stdout.on('data', resolve));
  return child;
}

function storyTitle(ws) { return /^title: (.+)$/m.exec(readFile(path.join(ws, STORY)))[1].replace(/^["']|["']$/g, ''); }

// ---- work approve ---------------------------------------------------------------------------------------------------------

test('work approve: no lock while the question waits (a second writer succeeds), the lock is held while it writes, released after', async () => {
  const ws = copyDemo();
  const title = storyTitle(ws);
  let sawQuestion = false;
  let lockedWrite = false;
  await quiet(() => approveWithAnswer(ws, STORY, {
    by: 'Priya Example',
    ask: async (question) => {
      sawQuestion = true;
      assert.match(question, /You are about to record that Priya Example has read work\/PEB-42\/story\.md and stands behind it\./);
      assert.ok(!fs.existsSync(lockPath(ws)), 'nothing is locked while the prompt is open');
      const other = otherWriter(ws);
      assert.equal(other.status, 0, `a second writer is not blocked by the prompt: ${other.stdout}${other.stderr}`);
      return title;
    },
    onLocked: () => {
      lockedWrite = true;
      assert.ok(fs.existsSync(lockPath(ws)), 'the lock is held for the write');
      const other = otherWriter(ws);
      assert.equal(other.status, 1);
      assert.match(other.stderr, REFUSED);
      assert.match(other.stderr, /"work approve"/);
    },
  }));
  assert.ok(sawQuestion && lockedWrite);
  assert.ok(!fs.existsSync(lockPath(ws)), 'released after the write');
  assert.match(readFile(path.join(ws, STORY)), /approved_by: Priya Example/);
});

test('work approve: a wrong title records nothing and never takes the lock; a file that changed while the prompt waited is refused', async () => {
  const ws = copyDemo();
  const title = storyTitle(ws);
  let locked = false;
  await assert.rejects(() => quiet(() => approveWithAnswer(ws, STORY, { by: 'Priya Example', ask: async () => 'something else', onLocked: () => { locked = true; } })), /Title did not match; nothing recorded\./);
  assert.equal(locked, false);
  assert.ok(!fs.existsSync(lockPath(ws)));
  assert.doesNotMatch(readFile(path.join(ws, STORY)), /approved_by/);
  // the artifact is edited by someone else after it was shown
  await assert.rejects(() => quiet(() => approveWithAnswer(ws, STORY, {
    by: 'Priya Example',
    ask: async () => { fs.appendFileSync(path.join(ws, STORY), '\nA late edit by someone else.\n'); return title; },
  })), /work\/PEB-42\/story\.md \(or the left-out list or ownership note shown with it\) changed while you were deciding, so nothing was recorded\. Read it again and run the command again\./);
  assert.doesNotMatch(readFile(path.join(ws, STORY)), /approved_by/, 'nothing was written');
  assert.ok(!fs.existsSync(lockPath(ws)), 'and the lock was let go');
  // another writer holds the lock when the owner has answered: refused, naming it, nothing written
  const fresh = copyDemo();
  const child = await holdLock(fresh);
  try {
    await assert.rejects(() => quiet(() => approveWithAnswer(fresh, STORY, { by: 'Priya Example', ask: async () => title })), REFUSED);
    assert.doesNotMatch(readFile(path.join(fresh, STORY)), /approved_by/);
  } finally { child.kill('SIGKILL'); }
});

// ---- own sign -------------------------------------------------------------------------------------------------------------

function ownedNote() {
  const ws = copyDemoWithClone();
  const input = {
    target: STORY, owner: 'priya',
    items: [
      { type: 'choice', focus: 'boundary', question: 'Which of these is out of scope for this story?', options: ['Holding the text until 07:00', 'Recording order status changes', 'Sending the 12:00 text at once'], expected: 2, answer: 2, quote: 'Order status changes are still recorded immediately; only the text is held.' },
      { type: 'words', focus: 'explain', question: 'What would you check first if this turned out wrong after handover?', answer: 'The queue that holds the text overnight.', quote: 'A text due between 22:00 and 07:00 local time is held until 07:00.' },
    ],
  };
  const f = path.join(ws, '.aik', 'verify', 'own-input.json');
  write(f, JSON.stringify(input));
  const r = node([path.join(ws, 'scripts', 'own.mjs'), '--workspace', ws, 'record', '--from', f]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const file = path.join(ws, 'ownership', 'work', 'PEB-42', 'story.md');
  return { ws, file, title: noteState(ws, file).parsed.data.title };
}

test('own sign: no lock while the question waits, the lock is held for the write, and a wrong title or a note changed meanwhile is refused', async () => {
  const { ws, file, title } = ownedNote();
  let held = false;
  await quiet(() => signWithAnswer(ws, STORY, {
    by: 'priya',
    ask: async (q) => {
      assert.match(q, /Type the note title \(".*"\) to confirm/);
      assert.ok(!fs.existsSync(lockPath(ws)), 'nothing is locked while the prompt is open');
      assert.equal(otherWriter(ws).status, 0, 'a second writer is not blocked');
      return title;
    },
    onLocked: () => {
      held = true;
      assert.ok(fs.existsSync(lockPath(ws)));
      const other = otherWriter(ws);
      assert.equal(other.status, 1);
      assert.match(other.stderr, REFUSED);
      assert.match(other.stderr, /"own sign"/);
    },
  }));
  assert.ok(held);
  assert.ok(!fs.existsSync(lockPath(ws)));
  assert.match(readFile(file), /^signed:/m);
  // a second note: wrong title, then a note edited while the prompt waited
  const second = ownedNote();
  await assert.rejects(() => quiet(() => signWithAnswer(second.ws, STORY, { by: 'priya', ask: async () => 'nope' })), /Title did not match; nothing recorded\./);
  assert.doesNotMatch(readFile(second.file), /^signed:/m);
  await assert.rejects(() => quiet(() => signWithAnswer(second.ws, STORY, {
    by: 'priya',
    ask: async () => { fs.appendFileSync(second.file, '\nAn edit made while the owner was reading.\n'); return second.title; },
  })), /changed while you were deciding \(or the lines it quotes did\), so nothing was signed\. Read it again and run the command again\./);
  assert.doesNotMatch(readFile(second.file), /^signed:/m);
  assert.ok(!fs.existsSync(lockPath(second.ws)));
});

// ---- adapters set ---------------------------------------------------------------------------------------------------------

test('adapters set: the connector question holds no lock; the lock is taken after the yes; a setting changed by someone else meanwhile is refused', async () => {
  const ws = copyDemo();
  let asked = false;
  const r = await setAdapter(ws, 'onedrive', 'connector:ms-365', {
    env: ENV, interactive: true, out: () => {},
    ask: async () => {
      asked = true;
      assert.ok(!fs.existsSync(lockPath(ws)), 'no lock while the question waits');
      assert.equal(otherWriter(ws).status, 0, 'a second writer is not blocked by the question');
      return 'y';
    },
  });
  assert.ok(asked);
  assert.equal(r.changed, true);
  assert.ok(!fs.existsSync(lockPath(ws)), 'released after the write');
  assert.match(readFile(path.join(ws, 'aik.config.yaml')), /onedrive: \{ kind: mcp, server: /);
  // someone else sets the same type while this person is deciding: nothing is written
  const before = readFile(path.join(ws, 'aik.config.yaml'));
  await assert.rejects(() => setAdapter(ws, 'confluence', 'connector:atlassian-remote', {
    env: ENV, interactive: true, out: () => {},
    ask: async () => {
      const other = node([path.join(ws, 'scripts', 'adapters.mjs'), '--workspace', ws, 'set', 'confluence', 'own']);
      assert.equal(other.status, 0, other.stdout + other.stderr);
      return 'y';
    },
  }), /the confluence setting changed while you were deciding \(someone else set it\), so nothing was changed\./);
  assert.match(readFile(path.join(ws, 'aik.config.yaml')), /confluence: \{ use: own/);
  assert.notEqual(readFile(path.join(ws, 'aik.config.yaml')), before);
  assert.ok(!fs.existsSync(lockPath(ws)));
  // another writer holds the lock when the person has said yes: refused, and nothing is set
  const child = await holdLock(ws);
  try {
    await assert.rejects(() => setAdapter(ws, 'github-pr', 'connector:github-mcp-server', { env: ENV, interactive: true, out: () => {}, ask: async () => 'y' }), REFUSED);
    assert.doesNotMatch(readFile(path.join(ws, 'aik.config.yaml')), /github-pr:/);
  } finally { child.kill('SIGKILL'); }
});

test('the three confirmations are locked only after the answer, in the code and the docs', () => {
  const read = (f) => readFile(path.resolve(f));
  assert.doesNotMatch(read('engine/scripts/work.mjs'), /cmd === 'new' \|\| cmd === 'approve'/);
  assert.match(read('engine/scripts/work.mjs'), /if \(cmd === 'new'\) lockOrExit\(ws, 'work new'\); \/\/ approve locks only after the owner has confirmed/);
  assert.doesNotMatch(read('engine/scripts/own.mjs'), /\['place', 'record', 'sign'\]/);
  assert.match(read('engine/scripts/adapters.mjs'), /if \(cmd === 'remove'\) lockOrExit\(ws, 'adapters remove'\); \/\/ set locks only after the person has confirmed/);
  assert.match(read('docs/workspace.md'), /take it only after you have confirmed, and check that what you were shown has not changed meanwhile/);
});
